(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);

  // Manual carousel: it stays on the selected slide while visitors read.
  const carousel = $('#event-carousel');
  if (carousel) {
    const slides = [...carousel.querySelectorAll('.event-slide')];
    const dots = [...carousel.querySelectorAll('.carousel-dot')];
    const titles = ['Year-End Civil War', '2025 · Smoke Spammers'];
    let current = 0;
    function showEventSlide(index) {
      current = (index + slides.length) % slides.length;
      slides.forEach((slide, i) => {
        slide.hidden = i !== current;
        slide.classList.toggle('is-active', i === current);
      });
      dots.forEach((dot, i) => dot.setAttribute('aria-pressed', String(i === current)));
      carousel.querySelector('.carousel-position').textContent = `${current + 1} / ${slides.length} · ${titles[current]}`;
    }
    carousel.classList.add('is-ready');
    function showLinkedEvent() {
      if (location.hash === '#champions-slide') showEventSlide(1);
      if (location.hash === '#civil-war-slide') showEventSlide(0);
    }
    showEventSlide(0);
    showLinkedEvent();
    window.addEventListener('hashchange', showLinkedEvent);
    carousel.querySelector('[data-carousel-previous]').addEventListener('click', () => showEventSlide(current - 1));
    carousel.querySelector('[data-carousel-next]').addEventListener('click', () => showEventSlide(current + 1));
    dots.forEach((dot, i) => dot.addEventListener('click', () => showEventSlide(i)));
    carousel.addEventListener('keydown', event => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        showEventSlide(current + (event.key === 'ArrowRight' ? 1 : -1));
      }
    });
    let touchStart;
    carousel.addEventListener('pointerdown', event => {
      touchStart = event.pointerType === 'touch' && !event.target.closest('button') ? { x: event.clientX, y: event.clientY } : null;
    });
    carousel.addEventListener('pointerup', event => {
      if (!touchStart) return;
      const dx = event.clientX - touchStart.x, dy = event.clientY - touchStart.y;
      touchStart = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) showEventSlide(current + (dx < 0 ? 1 : -1));
    });
    carousel.addEventListener('pointercancel', () => { touchStart = null; });
  }

  // One team at a time; all lineups remain available without JavaScript.
  const teamsCarousel = $('#teams-carousel');
  if (teamsCarousel) {
    const slides = [...teamsCarousel.querySelectorAll('.team-slide')];
    const tabs = [...teamsCarousel.querySelectorAll('.team-tab')];
    let current = 0;
    function showTeam(index) {
      current = (index + slides.length) % slides.length;
      slides.forEach((slide, i) => {
        slide.hidden = i !== current;
        slide.classList.toggle('is-active', i === current);
      });
      tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === current)));
      teamsCarousel.querySelector('.team-carousel-position').textContent = `${String(current + 1).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')} · ${tabs[current].textContent.trim()}`;
    }
    teamsCarousel.classList.add('is-ready');
    // Make a linked lineup visible before the browser scrolls to its fragment.
    function linkedTeam(hash) {
      return slides.findIndex(slide => '#' + slide.id === hash);
    }
    showTeam(Math.max(0, linkedTeam(location.hash)));
    document.querySelectorAll('#groups .group-team').forEach(link => {
      link.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const index = linkedTeam(link.hash);
        if (index >= 0) showTeam(index);
      });
    });
    window.addEventListener('hashchange', () => {
      const index = linkedTeam(location.hash);
      if (index >= 0 && slides[index].hidden) {
        showTeam(index);
        slides[index].scrollIntoView();
      }
    });
    tabs.forEach((tab, i) => tab.addEventListener('click', () => showTeam(i)));
    teamsCarousel.querySelector('[data-team-previous]').addEventListener('click', () => showTeam(current - 1));
    teamsCarousel.querySelector('[data-team-next]').addEventListener('click', () => showTeam(current + 1));
    teamsCarousel.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      showTeam(event.key === 'Home' ? 0 : event.key === 'End' ? slides.length - 1 : current + (event.key === 'ArrowRight' ? 1 : -1));
      if (event.target.closest('.team-tab')) tabs[current].focus();
    });
    let touchStart;
    teamsCarousel.addEventListener('pointerdown', event => {
      touchStart = event.pointerType === 'touch' && !event.target.closest('button') ? { x: event.clientX, y: event.clientY } : null;
    });
    teamsCarousel.addEventListener('pointerup', event => {
      if (!touchStart) return;
      const dx = event.clientX - touchStart.x, dy = event.clientY - touchStart.y;
      touchStart = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) showTeam(current + (dx < 0 ? 1 : -1));
    });
    teamsCarousel.addEventListener('pointercancel', () => { touchStart = null; });
  }
})();
