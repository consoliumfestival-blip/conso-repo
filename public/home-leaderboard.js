// Live public standings from /api/public-version & /api/public-snapshot without changing the home scene.
import { m as getLenis, v as smoothScrollTo } from '/assets/RouteLink-conso26v2.js';

if (typeof window !== 'undefined') {
  window.__consoSmoothScrollTo = (target, offset = 0) => {
    document.documentElement.classList.remove('is-locked');
    const lenis = typeof getLenis === 'function' ? getLenis() : null;
    if (lenis && typeof lenis.scrollTo === 'function') {
      lenis.start?.();
      lenis.scrollTo(target, {
        offset,
        duration: 1.15,
        easing: (t) => 1 - Math.pow(1 - t, 4),
        force: true,
      });
      return;
    }
    smoothScrollTo(target, offset);
  };
}

const DEFAULT_TENANT = '45a0c1a0-bda0-4806-8477-f3fd3d6dfbbe';
const LEGACY_TENANT_ALIAS = 'f87172d1-ed27-4db4-842c-cc00d3d56de2';
let cachedSnapshot = null;

function readStoredSnapshot(key) {
  try {
    const raw = localStorage.getItem(key) ?? sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStoredSnapshot(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }
}

function clearStoredSnapshot(key) {
  try { localStorage.removeItem(key); } catch {}
  try { sessionStorage.removeItem(key); } catch {}
}

function getScope() {
  const params = new URLSearchParams(location.search);
  const rawTenant = params.get('tenant_id');
  const isDefaultTenant = !rawTenant || rawTenant === DEFAULT_TENANT || rawTenant === LEGACY_TENANT_ALIAS;
  const tenant = isDefaultTenant ? DEFAULT_TENANT : rawTenant;
  const customTenant = isDefaultTenant ? null : rawTenant;
  const festivalId = params.get('festival_id');
  return { tenant, customTenant, festivalId };
}

const SNAP_VERSION_COOLDOWN_MS = 30_000;

async function fetchStandings(force = false) {
  const { tenant, festivalId } = getScope();
  const snapStorageKey = `conso_pub_snap_v2:${tenant}:${festivalId || 'active'}`;
  const stored = readStoredSnapshot(snapStorageKey);
  if (!cachedSnapshot && stored?.data && stored.data.tenant_id === tenant) {
    cachedSnapshot = stored.data;
  }
  if (
    !force
    && cachedSnapshot
    && cachedSnapshot.tenant_id === tenant
    && cachedSnapshot.revision
    && stored?.checkedAt
    && (Date.now() - Number(stored.checkedAt)) < SNAP_VERSION_COOLDOWN_MS
  ) {
    return cachedSnapshot;
  }

  const verParams = new URLSearchParams({ tenant_id: tenant });
  const verRes = await fetch(`/api/public-version?${verParams}`, {
    cache: 'no-store',
    credentials: 'omit',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!verRes.ok) throw new Error('Version unavailable');
  const version = await verRes.json();
  const checkedAt = Date.parse(version.checked_at);
  if (
    version.tenant_id !== tenant
    || !(version.revision === null || (typeof version.revision === 'string' && /^(0|[1-9][0-9]*)$/.test(version.revision)))
    || !Number.isFinite(checkedAt)
    || checkedAt > Date.now() + 10000
    || checkedAt < Date.now() - 15000
  ) {
    throw new Error('Invalid version');
  }

  if (version.revision === null) {
    clearStoredSnapshot(snapStorageKey);
  } else if (!force && cachedSnapshot && cachedSnapshot.revision === version.revision) {
    writeStoredSnapshot(snapStorageKey, {
      etag: stored?.etag || null,
      checkedAt: Date.now(),
      data: cachedSnapshot,
    });
    return cachedSnapshot;
  }

  const snapParams = new URLSearchParams({ tenant_id: tenant });
  if (festivalId) snapParams.set('festival_id', festivalId);
  const snapRes = await fetch(`/api/public-snapshot?${snapParams}`, {
    cache: 'no-store',
    credentials: 'omit',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!snapRes.ok) throw new Error('Standings unavailable');
  const data = await snapRes.json();
  if (
    data.tenant_id !== tenant
    || data.revision !== version.revision
    || !Number.isFinite(Date.parse(data.generated_at))
  ) {
    throw new Error('Invalid snapshot');
  }
  const normalizedData = { _schema: 3, ...data };
  cachedSnapshot = normalizedData;
  if (normalizedData.revision && normalizedData.features?.public_page === true) {
    writeStoredSnapshot(snapStorageKey, {
      etag: snapRes.headers.get('ETag') || null,
      checkedAt: Date.now(),
      data: normalizedData,
    });
  } else {
    clearStoredSnapshot(snapStorageKey);
  }
  return normalizedData;
}

const TEAM_PALETTE = ['#6D28D9', '#E11D48', '#2563EB', '#10B981', '#F59E0B'];
const TEAM_COLOR_RULES = [
  ['cosmix', '#6D28D9'],
  ['cognix', '#E11D48'],
  ['clarix', '#2563EB'],
  ['glifix', '#10B981'],
  ['zenix', '#F59E0B'],
];

function resolveTeamColor(team, stableIndex) {
  if (team?.color) return team.color;
  const name = String(team?.organisation_name || '').toLowerCase();
  for (const [needle, color] of TEAM_COLOR_RULES) {
    if (name.includes(needle)) return color;
  }
  return TEAM_PALETTE[stableIndex % TEAM_PALETTE.length];
}

async function install(section) {
  if (section.classList.contains('home-leaderboard')) return;
  section.classList.add('home-leaderboard');

  section.querySelector('.register__head')?.remove();

  const mega = section.querySelector('.mega');
  mega?.removeAttribute('href');
  mega?.removeAttribute('target');
  mega?.removeAttribute('rel');
  mega?.removeAttribute('data-cursor');
  mega?.setAttribute('role', 'presentation');
  mega?.setAttribute('aria-hidden', 'true');
  mega?.setAttribute('tabindex', '-1');
  mega?.querySelectorAll('.mega__label').forEach((label) => label.replaceChildren('Leaderboard'));

  const list = document.createElement('ol');
  list.className = 'home-leaderboard__list';
  list.setAttribute('aria-label', 'Team points');
  section.querySelector('.register__action')?.append(list);

  const views = [];
  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function addView(kind, content) {
    views.push({ kind, content, limit: 5 });
  }
  addView('standings', list);
  const block = node('section', 'public-section');
  block.id = 'public-results';
  block.tabIndex = -1;
  block.setAttribute('aria-label', 'Festival sections');
  const navList = node('div', 'public-section__nav-list');
  let individualNavBtn = null;
  if (mega) {
    for (const labelText of ['Results', 'Schedule', 'Standings', 'Individual', 'Media']) {
      const btn = node('button', 'mega public-section__banner public-section__nav-btn');
      btn.type = 'button';
      if (labelText === 'Individual') {
        btn.hidden = true;
        btn.dataset.individualNav = '1';
        individualNavBtn = btn;
      }
      for (const child of mega.children) {
        if (!child.classList.contains('mega__arrow')) btn.append(child.cloneNode(true));
      }
      btn.querySelectorAll('.mega__label').forEach((label) => { label.textContent = labelText; });
      btn.querySelectorAll('.mega__orbit').forEach((orbit) => {
        orbit.removeAttribute('style');
      });
      btn.addEventListener('click', (event) => {
        event.preventDefault();
        const routePath = labelText === 'Schedule' ? '/schedules' : '/' + labelText.toLowerCase();
        const url = new URL(routePath, location.origin);
        const { customTenant, festivalId } = getScope();
        if (customTenant) url.searchParams.set('tenant_id', customTenant);
        if (festivalId) url.searchParams.set('festival_id', festivalId);
        const nextUrl = url.pathname + url.search;
        if (window.__consoTransition) window.__consoTransition.go(nextUrl, labelText);
        else location.assign(nextUrl);
      });
      navList.append(btn);
    }
  }
  block.append(navList);
  section.append(block);
  const resultsSection = section.querySelector('#public-results');
  if (resultsSection && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let revealFrame = 0;
    let listening = false;
    const updateReveal = () => {
      revealFrame = 0;
      if (!resultsSection.isConnected) {
        window.removeEventListener('scroll', scheduleReveal);
        window.removeEventListener('resize', scheduleReveal);
        listening = false;
        return;
      }
      const viewport = window.innerHeight;
      const top = resultsSection.getBoundingClientRect().top;
      const progress = Math.max(0, Math.min(1, (viewport - top) / (viewport * 1.2)));
      const eased = progress * progress * (3 - 2 * progress);
      resultsSection.style.setProperty('--result-opacity', eased.toFixed(3));
      resultsSection.style.setProperty('--result-fade', `${45 * (1 - eased)}vh`);
    };
    const scheduleReveal = () => {
      if (!revealFrame) revealFrame = requestAnimationFrame(updateReveal);
    };
    const attach = () => {
      if (listening) return;
      listening = true;
      window.addEventListener('scroll', scheduleReveal, { passive: true });
      window.addEventListener('resize', scheduleReveal, { passive: true });
      scheduleReveal();
    };
    const detach = () => {
      if (!listening) return;
      listening = false;
      window.removeEventListener('scroll', scheduleReveal);
      window.removeEventListener('resize', scheduleReveal);
      if (revealFrame) {
        cancelAnimationFrame(revealFrame);
        revealFrame = 0;
      }
    };
    if (typeof IntersectionObserver === 'function') {
      const revealObserver = new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting) attach();
        else detach();
      }, { rootMargin: '250px 0px' });
      revealObserver.observe(resultsSection);
    } else {
      attach();
    }
  }
  let snapshot = null;
  let loadError = false;
  let pending = false;
  const cardStore = new Map();
  const teamColorIndex = new Map();

  function getOrCreateCard(team) {
    const key = String(team.organisation_id || team.organisation_name || '');
    if (!teamColorIndex.has(key)) teamColorIndex.set(key, teamColorIndex.size);
    const color = resolveTeamColor(team, teamColorIndex.get(key));
    let entry = cardStore.get(key);
    if (!entry) {
      const item = document.createElement('li');
      item.className = 'home-leaderboard__card';
      const left = document.createElement('div');
      left.className = 'home-leaderboard__left';
      const rank = document.createElement('span');
      rank.className = 'home-leaderboard__rank';
      const name = document.createElement('span');
      name.className = 'home-leaderboard__name';
      left.append(rank, name);
      const points = document.createElement('strong');
      points.className = 'home-leaderboard__points';
      item.append(left, points);
      entry = { item, rank, name, points, lastPoints: null };
      cardStore.set(key, entry);
    }
    entry.item.style.setProperty('--team-c', color);
    entry.name.textContent = team.organisation_name;
    return entry;
  }

  function render(onlyView, animateFlip = false) {
    if (individualNavBtn) {
      const showIndividualNav = snapshot?.features?.public_page === true
        && snapshot?.features?.public_leaderboard === true
        && snapshot?.features?.sections?.results === true
        && snapshot?.settings?.is_public_visible === true
        && (snapshot?.settings?.show_individual_rankings === true || snapshot?.settings?.show_category_top_scorers === true);
      individualNavBtn.hidden = !showIndividualNav;
    }
    for (const view of onlyView ? [onlyView] : views) {
      const { kind, content } = view;
      if (loadError || !snapshot) {
        content.replaceChildren(node('li', 'home-leaderboard__empty', loadError ? 'Live standings are temporarily unavailable.' : 'Loading live standings…'));
        continue;
      }
      const allowed = snapshot?.features?.public_page === true && (kind === 'schedule'
        ? snapshot.features.sections?.schedule === true
        : snapshot.features.sections?.results === true && (kind === 'standings'
          ? snapshot.features.public_leaderboard === true && snapshot.settings?.is_public_visible === true
          : snapshot.settings?.is_public_visible === true));
      if (!allowed) {
        content.replaceChildren(node('li', 'home-leaderboard__empty', 'Standings are currently unavailable.'));
        continue;
      }
      const sorted = [...(snapshot.leaderboard || [])]
        .sort((a, b) => Number(b.total_points || 0) - Number(a.total_points || 0));
      const filtered = sorted.slice(0, view.limit);

      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const prevPositions = new Map();
      if (animateFlip && !reducedMotion) {
        for (const child of content.children) {
          if (child.classList.contains('home-leaderboard__card')) {
            prevPositions.set(child, child.getBoundingClientRect().top);
          }
        }
      }

      const nodes = [];
      filtered.forEach((team, idx) => {
        const entry = getOrCreateCard(team);
        const pts = Number(team.total_points || 0);
        entry.rank.textContent = `#${idx + 1}`;
        entry.points.textContent = `${pts} pts`;
        if (entry.lastPoints !== null && entry.lastPoints !== pts) {
          entry.item.classList.remove('is-updated');
          void entry.item.offsetWidth;
          entry.item.classList.add('is-updated');
          window.clearTimeout(entry.popTimer);
          entry.popTimer = window.setTimeout(() => entry.item.classList.remove('is-updated'), 650);
        }
        entry.lastPoints = pts;
        nodes.push(entry.item);
      });

      content.replaceChildren(...nodes);
      if (sorted.length > view.limit) {
        const more = node('button', 'public-section__more', 'Show more');
        more.type = 'button';
        more.addEventListener('click', () => { view.limit += 5; render(view); });
        content.append(more);
      }

      if (animateFlip && !reducedMotion && prevPositions.size) {
        for (const item of nodes) {
          const oldTop = prevPositions.get(item);
          if (oldTop == null) continue;
          const deltaY = oldTop - item.getBoundingClientRect().top;
          if (Math.abs(deltaY) < 1) continue;
          item.classList.toggle('is-rising', deltaY > 0);
          item.style.transition = 'none';
          item.style.transform = `translate3d(0, ${deltaY}px, 0)`;
        }
        content.getBoundingClientRect();
        requestAnimationFrame(() => {
          for (const item of nodes) {
            if (!item.style.transform) continue;
            item.style.transition = 'transform 0.65s cubic-bezier(0.22, 1, 0.36, 1)';
            item.style.transform = 'translate3d(0, 0, 0)';
            const cleanup = () => {
              item.style.transition = '';
              item.style.transform = '';
              item.classList.remove('is-rising');
              item.removeEventListener('transitionend', cleanup);
            };
            item.addEventListener('transitionend', cleanup);
          }
        });
      }

      if (!filtered.length) {
        content.replaceChildren(node('li', 'home-leaderboard__empty', 'No standings published yet.'));
      }
    }
  }

  async function refresh(force = false) {
    if (pending || !section.isConnected) return;
    pending = true;
    const { tenant, festivalId } = getScope();
    const initialStored = readStoredSnapshot(`conso_pub_snap_v2:${tenant}:${festivalId || 'active'}`);
    if (!snapshot && initialStored?.data && initialStored.data.tenant_id === tenant) {
      cachedSnapshot = initialStored.data;
      snapshot = initialStored.data;
      loadError = false;
      if (section.isConnected) render(undefined, false);
    } else if (!snapshot && !loadError && views[0]) {
      views[0].content.replaceChildren(node('li', 'home-leaderboard__empty', 'Loading live standings…'));
    }
    try {
      const next = await fetchStandings(force);
      const changed = !snapshot || snapshot.revision !== next.revision;
      snapshot = next;
      loadError = false;
      if (section.isConnected && (changed || force)) render(undefined, changed);
    } catch {
      if (!snapshot) {
        loadError = true;
        if (section.isConnected) render(undefined, false);
      }
    } finally {
      pending = false;
    }
  }
  await refresh();

}

const initialSection = document.querySelector('section#register');
if (initialSection) {
  install(initialSection);
} else {
  const observer = new MutationObserver(() => {
    const section = document.querySelector('section#register');
    if (section) {
      observer.disconnect();
      install(section);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
