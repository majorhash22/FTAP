(() => {
  'use strict';
  const section = document.querySelector('#groups');
  const status = section.querySelector('#groups-status');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const base = local ? location.origin : window.FTAP_CONFIG?.matchApiBaseUrl || location.href;
  const endpoint = new URL('/api/groups', base);
  const blocks = [...section.querySelectorAll('.groups-grid > section')].map(block => {
    const teams = new Map([...block.querySelectorAll('.group-team')].map(link => {
      const id = [...link.classList].find(name => name.startsWith('team-')).slice(5);
      const name = link.querySelector('img').nextSibling.textContent.trim();
      const record = document.createElement('span');
      record.className = 'group-record';
      link.append(record);
      return [id, { name, record }];
    }));
    const list = document.createElement('ol');
    list.className = 'group-games';
    list.setAttribute('aria-label', block.querySelector('h3').textContent + ' matches');
    block.append(list);
    return { teams, list };
  });

  function label(className, text) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  }
  function render(groups) {
    let complete = 0;
    groups.forEach(({ matches }, index) => {
      const { list, teams } = blocks[index];
      const rows = matches.map(({ home, away, winner }, i) => {
        const row = document.createElement('li');
        const side = id => {
          const team = label('group-side', teams.get(id).name);
          if (winner === id) {
            team.classList.add('group-winner');
            team.append(label('group-win-mark', 'Won'));
          }
          return team;
        };
        if (winner) complete++;
        row.append(label('group-number', 'Game ' + (i + 1)), side(home), label('group-vs', 'vs'), side(away));
        return row;
      });
      list.replaceChildren(...rows);
      teams.forEach(({ record }, id) => {
        const played = matches.filter(m => m.winner && (m.home === id || m.away === id));
        const wins = played.filter(m => m.winner === id).length;
        record.textContent = wins + 'W · ' + (played.length - wins) + 'L';
      });
    });
    return complete + ' of 6 matches complete';
  }

  let inView = false, loading = false, lastData = '', summary = '';
  async function refresh() {
    if (!inView || document.hidden || loading) return;
    loading = true;
    try {
      const response = await fetch(endpoint, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error();
      const { groups } = await response.json();
      const data = JSON.stringify(groups);
      if (data !== lastData) {
        summary = render(groups);
        lastData = data;
      }
      if (status.textContent !== summary) status.textContent = summary;
    } catch {
      status.textContent = lastData ? 'Showing the last available results. Reconnecting…' : 'Results unavailable. Retrying…';
    } finally {
      loading = false;
    }
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      refresh();
    }, { rootMargin: '300px' }).observe(section);
  } else {
    inView = true;
    refresh();
  }
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 15000);
})();
