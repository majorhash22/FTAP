(() => {
  'use strict';
  const section = document.querySelector('#groups');
  const status = section.querySelector('#groups-status');
  const playoffs = document.querySelector('#playoffs');
  const playoffStatus = document.querySelector('#playoffs-status');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const base = local ? location.origin : window.FTAP_CONFIG?.matchApiBaseUrl || location.href;
  const endpoint = new URL('/api/groups', base);
  for (const link of document.querySelectorAll('.prediction-link')) {
    link.href = new URL('/predictions/' + link.hash, base).href;
  }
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

  const teamNames = new Map(blocks.flatMap(({ teams }) => [...teams].map(([id, team]) => [id, team.name])));
  function renderPlayoffs(matches) {
    const results = new Map(matches.map(match => [match.id, match]));
    for (const node of playoffs.querySelectorAll('[data-series]')) {
      const match = results.get(node.dataset.series);
      const slots = [match?.home, match?.away].map((id, index) => {
        const won = id && id === match.winner;
        const row = label('playoff-side' + (won ? ' playoff-winner' : ''), '');
        const name = label('playoff-name', teamNames.get(id) || 'TBD');
        if (id && match.twiceToBeat === id) {
          name.append(label('playoff-advantage', 'Twice to beat'));
        } else if (match?.twiceToBeat && match.score && !match.winner) {
          name.append(label('playoff-advantage', 'Game 2 required'));
        }
        row.append(name, label('playoff-score', match?.score?.[index] ?? '–'));
        if (won) row.append(label('visually-hidden', 'Winner'));
        return row;
      });
      node.replaceChildren(...slots);
      if (node.closest('.lower-one') && !match?.twiceToBeat) {
        node.append(label('playoff-format', 'BO1'));
      }
    }
    const champion = teamNames.get(results.get('gf')?.winner);
    const slot = document.querySelector('#playoff-champion');
    slot.textContent = champion || 'TBD';
    slot.parentElement.classList.toggle('playoff-winner', !!champion);
    return champion ? 'Champion · ' + champion : matches.filter(m => m.winner).length + ' of ' + matches.length + ' series complete';
  }
  renderPlayoffs([]);

  const visible = new Set();
  let loading = false, lastData = '', summary = '', playoffSummary = '';
  async function refresh() {
    if (!visible.size || document.hidden || loading) return;
    loading = true;
    try {
      const response = await fetch(endpoint, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error();
      const { groups, playoffs: matches } = await response.json();
      const data = JSON.stringify([groups, matches]);
      if (data !== lastData) {
        summary = render(groups);
        playoffSummary = matches ? renderPlayoffs(matches) : 'Waiting for playoff results…';
        lastData = data;
      }
      if (status.textContent !== summary) status.textContent = summary;
      if (playoffStatus.textContent !== playoffSummary) playoffStatus.textContent = playoffSummary;
    } catch {
      playoffStatus.textContent = status.textContent = lastData ? 'Showing the last available results. Reconnecting…' : 'Results unavailable. Retrying…';
    } finally {
      loading = false;
    }
  }
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      refresh();
    }, { rootMargin: '300px' });
    observer.observe(section);
    observer.observe(playoffs);
  } else {
    visible.add(section);
    refresh();
  }
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 15000);
})();
