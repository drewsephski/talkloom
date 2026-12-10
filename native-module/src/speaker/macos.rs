use super::bounded_start::{self, Outcome};
use super::core_audio;
use super::sck;
use crate::capture_log;
use anyhow::Result;
use ringbuf::HeapCons;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// How long a Core Audio tap may take to open before ScreenCaptureKit is tried.
/// It opens in well under a second unless macOS is asking the user for the
/// System Audio Recording permission, which holds the call for up to 90 s.
const TAP_START_LIMIT: Duration = Duration::from_secs(4);

/// When each tap start that has not returned yet began.
static TAP_STARTS: Mutex<Vec<(u32, Instant)>> = Mutex::new(Vec::new());
static NEXT_TAP_START: AtomicU32 = AtomicU32::new(0);

/// Held by the thread that is starting a tap.
struct TapStart(u32);

impl TapStart {
    fn begin() -> Self {
        let id = NEXT_TAP_START.fetch_add(1, Ordering::Relaxed);
        starts().push((id, Instant::now()));
        TapStart(id)
    }
}

impl Drop for TapStart {
    fn drop(&mut self) {
        starts().retain(|(id, _)| *id != self.0);
    }
}

fn starts() -> MutexGuard<'static, Vec<(u32, Instant)>> {
    TAP_STARTS.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Whether macOS is holding a tap start, which in practice means its System
/// Audio Recording question is on screen, unanswered.
pub fn tap_start_blocked() -> bool {
    starts().iter().any(|(_, began)| began.elapsed() >= TAP_START_LIMIT)
}

/// Whether a device name is our own tap's aggregate device.
pub fn is_own_tap_device(name: &str) -> bool {
    name == core_audio::TAP_DEVICE_NAME
}

/// Carries the opened tap from the thread that started it to the capture thread.
struct Handover(Result<core_audio::SpeakerInput>);
// SAFETY: the tap and its aggregate device are HAL object ids, usable from any
// thread; the format object is immutable with atomic reference counts; the ring
// buffer halves are Send. Ownership moves whole, nothing stays behind.
unsafe impl Send for Handover {}

pub use super::sck::active_display_count;
pub use super::sck::list_output_devices;

pub struct SpeakerInput {
    backend: BackendInput,
}

enum BackendInput {
    CoreAudio(core_audio::SpeakerInput),
    Sck(sck::SpeakerInput),
}

impl SpeakerInput {
    /// `stop` is the capture's own stop flag: a start that macOS holds must not
    /// outlive the meeting, because stop() joins this thread from the JS thread.
    pub fn new_until(device_id: Option<String>, stop: &AtomicBool) -> Result<Self> {
        if device_id.as_deref() == Some("sck") {
            println!("[SpeakerInput] SCK backend explicitly requested.");
            return Self::open_sck(device_id);
        }

        // An earlier start is still held: another tap would only join the queue.
        let screen_recording = core_graphics::access::ScreenCaptureAccess.preflight();
        if tap_start_blocked() && screen_recording {
            capture_log::record("[SpeakerInput] An earlier CoreAudio tap start is still held by macOS; using ScreenCaptureKit.".to_string());
            return Self::open_sck(device_id);
        }

        // Try CoreAudio Tap first (Default)
        println!("[SpeakerInput] Initializing CoreAudio Tap backend...");
        let id = device_id.clone();
        let pending = match bounded_start::run(TAP_START_LIMIT, stop, move || {
            let _held = TapStart::begin();
            Handover(core_audio::SpeakerInput::new(id))
        }) {
            Outcome::Ready(Handover(Ok(input))) => {
                println!("[SpeakerInput] CoreAudio Tap backend initialized.");
                return Ok(Self { backend: BackendInput::CoreAudio(input) });
            }
            Outcome::Ready(Handover(Err(e))) => {
                println!("[SpeakerInput] CoreAudio Tap initialization failed: {}. Falling back to ScreenCaptureKit.", e);
                return Self::open_sck(device_id);
            }
            Outcome::Stopped => return Err(anyhow::anyhow!("stopped while the CoreAudio tap was starting")),
            Outcome::Late(pending) => pending,
        };

        capture_log::record(format!(
            "[SpeakerInput] CoreAudio tap still not open after {} ms: macOS is most likely waiting for the System Audio Recording question to be answered.",
            TAP_START_LIMIT.as_millis()
        ));
        // Only with the Screen Recording grant in hand: without it this would put
        // a second question on top of the one the user has not answered yet.
        if screen_recording {
            match Self::open_sck(device_id) {
                Ok(input) => {
                    capture_log::record("[SpeakerInput] Using ScreenCaptureKit for this capture instead.".to_string());
                    return Ok(input);
                }
                Err(e) => capture_log::record(format!("[SpeakerInput] ScreenCaptureKit could not stand in: {}. Waiting for the tap.", e)),
            }
        }
        match pending.wait(stop) {
            Some(Handover(Ok(input))) => Ok(Self { backend: BackendInput::CoreAudio(input) }),
            Some(Handover(Err(e))) => Err(e),
            None => Err(anyhow::anyhow!("stopped while the CoreAudio tap was starting")),
        }
    }

    fn open_sck(device_id: Option<String>) -> Result<Self> {
        Ok(Self { backend: BackendInput::Sck(sck::SpeakerInput::new(device_id)?) })
    }

    pub fn stream(self) -> Result<SpeakerStream> {
        match self.backend {
            BackendInput::CoreAudio(input) => {
                let stream = input.stream()?;
                Ok(SpeakerStream {
                    backend: BackendStream::CoreAudio(stream),
                })
            }
            BackendInput::Sck(input) => {
                let stream = input.stream()?;
                Ok(SpeakerStream {
                    backend: BackendStream::Sck(stream),
                })
            }
        }
    }
}

pub struct SpeakerStream {
    backend: BackendStream,
}

enum BackendStream {
    CoreAudio(core_audio::SpeakerStream),
    Sck(sck::SpeakerStream),
}

impl SpeakerStream {
    pub fn sample_rate(&self) -> u32 {
        match &self.backend {
            BackendStream::CoreAudio(s) => s.sample_rate(),
            BackendStream::Sck(s) => s.sample_rate(),
        }
    }

    pub fn take_consumer(&mut self) -> Option<HeapCons<f32>> {
        match &mut self.backend {
            BackendStream::CoreAudio(s) => s.take_consumer(),
            BackendStream::Sck(s) => s.take_consumer(),
        }
    }

    /// The reason the platform stopped the stream underneath us, once.
    /// `None` while healthy. CoreAudio taps have no stop callback of their own;
    /// their route changes are handled by main.ts's default-output watcher.
    pub fn take_stop_error(&self) -> Option<String> {
        match &self.backend {
            BackendStream::CoreAudio(_) => None,
            BackendStream::Sck(s) => s.take_stop_error(),
        }
    }

    /// Which backend actually ended up capturing — the JS side compares this
    /// with what the user requested ("sck") to notice a silent fallback.
    pub fn backend_name(&self) -> &'static str {
        match &self.backend {
            BackendStream::CoreAudio(s) => s.backend_name(),
            BackendStream::Sck(s) => s.backend_name(),
        }
    }

    /// Pause the underlying audio stream without destroying it.
    pub fn pause(&mut self) {
        match &mut self.backend {
            BackendStream::CoreAudio(s) => s.pause(),
            BackendStream::Sck(_s) => {
                println!("[SpeakerStream] SCK pause: no-op (managed by capture thread)");
            }
        }
    }

    /// Resume the underlying audio stream.
    /// Returns Err for CoreAudio (needs full recreation); SCK is a no-op.
    pub fn resume(&mut self) -> Result<()> {
        match &mut self.backend {
            BackendStream::CoreAudio(s) => s.resume(),
            BackendStream::Sck(_s) => {
                println!("[SpeakerStream] SCK resume: no-op (stream remains active)");
                Ok(())
            }
        }
    }
}
