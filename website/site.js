// The motion the desktop app has: the button's lens, the answer arriving word
// by word, and the highlight that slides down the section list.
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

for (const button of document.querySelectorAll('.glass')) {
  button.addEventListener('pointermove', (e) => {
    if (still) return;
    const box = button.getBoundingClientRect();
    button.style.setProperty('--mx', `${((e.clientX - box.left) / box.width) * 100}%`);
    button.style.setProperty('--my', `${((e.clientY - box.top) / box.height) * 100}%`);
  });
}

const call = document.querySelector('.call');
if (call && !still) call.play().catch(() => {});

const answer = document.querySelector('.answer');
if (answer && !still) {
  const words = answer.textContent.trim().split(/\s+/);
  answer.innerHTML = '<span class="thinking">Thinking</span>';
  setTimeout(() => {
    answer.textContent = '';
    words.forEach((word, i) => {
      const span = document.createElement('span');
      span.className = 'w';
      span.style.animationDelay = `${i * 45}ms`;
      span.textContent = word;
      answer.append(span, ' ');
    });
  }, 1700);
}

const toc = document.querySelector('.toc');
if (toc) {
  const links = [...toc.querySelectorAll('a')];
  const heads = links.map((a) => document.getElementById(a.hash.slice(1)));
  const at = toc.querySelector('.at');
  let picked = null; // a clicked section stays marked until the page moves again
  let landed = null;
  let landing;
  let queued = false;
  const mark = () => {
    queued = false;
    if (landed !== null && Math.abs(scrollY - landed) > 2) picked = landed = null;
    const last = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    const i = picked ?? (last ? heads.length - 1 : heads.findLastIndex((h) => h.getBoundingClientRect().top < 160));
    links.forEach((a, n) => (n === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
    at.style.opacity = i < 0 ? 0 : 1;
    if (i < 0) return;
    at.style.transform = `translateY(${links[i].offsetTop}px)`;
    at.style.height = `${links[i].offsetHeight}px`;
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(mark); } };
  links.forEach((a, i) => a.addEventListener('click', () => {
    picked = i;
    landed = null;
    clearTimeout(landing);
    landing = setTimeout(() => { landed = scrollY; }, 1000); // the smooth scroll is over
    queue();
  }));
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  mark();
}
