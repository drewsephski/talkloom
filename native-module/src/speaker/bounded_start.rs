//! Starting a capture backend that can block for a long time.
//!
//! macOS holds the first call that opens a Core Audio tap
//! (AudioDeviceCreateIOProcID on its aggregate device) until the user has
//! answered the "record system audio" question, and gives up only after about
//! 90 s. The capture thread used to sit in that call: a meeting heard nothing,
//! and stop(), which joins the capture thread from the JS thread, froze the
//! app for the rest of the wait. `run` puts the call on its own thread and
//! returns when it finishes, when the limit passes or when the capture is
//! stopped, whichever comes first.
//!
//! Pure threading, so it is tested on every platform; only macos.rs uses it.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

const POLL: Duration = Duration::from_millis(20);

pub enum Outcome<T> {
    Ready(T),
    /// Still running when the limit passed. `Pending::wait` picks it up;
    /// dropping it leaves the call to finish, and its result is dropped on its
    /// own thread.
    Late(Pending<T>),
    Stopped,
}

pub struct Pending<T>(Receiver<T>);

impl<T> Pending<T> {
    /// The result, or None when the capture was stopped (or the call panicked).
    pub fn wait(self, stop: &AtomicBool) -> Option<T> {
        match wait(self.0, stop, None) {
            Outcome::Ready(value) => Some(value),
            _ => None,
        }
    }
}

pub fn run<T, F>(limit: Duration, stop: &AtomicBool, start: F) -> Outcome<T>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        // Nobody waiting any more: the value comes back in the error and is
        // dropped here, which is what releases a tap that started too late.
        let _ = tx.send(start());
    });
    wait(rx, stop, Some(limit))
}

fn wait<T>(rx: Receiver<T>, stop: &AtomicBool, limit: Option<Duration>) -> Outcome<T> {
    let started = Instant::now();
    loop {
        match rx.recv_timeout(POLL) {
            Ok(value) => return Outcome::Ready(value),
            Err(RecvTimeoutError::Disconnected) => return Outcome::Stopped,
            Err(RecvTimeoutError::Timeout) => {}
        }
        if stop.load(Ordering::Relaxed) {
            return Outcome::Stopped;
        }
        if limit.is_some_and(|l| started.elapsed() >= l) {
            return Outcome::Late(Pending(rx));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    fn go() -> AtomicBool {
        AtomicBool::new(false)
    }

    #[test]
    fn a_quick_start_is_returned() {
        assert!(matches!(run(Duration::from_secs(5), &go(), || 7), Outcome::Ready(7)));
    }

    #[test]
    fn a_blocked_start_is_late_and_can_still_be_collected() {
        let (release, gate) = mpsc::channel::<()>();
        let began = Instant::now();
        let outcome = run(Duration::from_millis(60), &go(), move || {
            let _ = gate.recv();
            9
        });
        let Outcome::Late(pending) = outcome else { panic!("expected Late") };
        assert!(began.elapsed() < Duration::from_secs(2));
        release.send(()).unwrap();
        assert_eq!(pending.wait(&go()), Some(9));
    }

    #[test]
    fn stopping_returns_while_the_start_is_still_blocked() {
        let (_release, gate) = mpsc::channel::<()>();
        let stop = Arc::new(go());
        let s = stop.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(50));
            s.store(true, Ordering::Relaxed);
        });
        let began = Instant::now();
        let outcome = run(Duration::from_secs(60), &stop, move || {
            let _ = gate.recv();
        });
        assert!(matches!(outcome, Outcome::Stopped));
        assert!(began.elapsed() < Duration::from_secs(5));
    }

    /// The tap that finally opens after another backend took over must be
    /// released, not left running.
    #[test]
    fn a_result_nobody_waits_for_is_dropped() {
        struct OnDrop(mpsc::Sender<()>);
        impl Drop for OnDrop {
            fn drop(&mut self) {
                let _ = self.0.send(());
            }
        }
        let (dropped, seen) = mpsc::channel();
        let (release, gate) = mpsc::channel::<()>();
        let outcome = run(Duration::from_millis(30), &go(), move || {
            let _ = gate.recv();
            OnDrop(dropped)
        });
        assert!(matches!(outcome, Outcome::Late(_)));
        drop(outcome);
        release.send(()).unwrap();
        assert!(seen.recv_timeout(Duration::from_secs(5)).is_ok());
    }
}
