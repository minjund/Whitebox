'use strict';
// Named groups: a group is made only when the person means it. A terminal or
// panel dropped on "새 그룹" makes one; a screen that mixes terminals of two or
// more panels becomes one. A split inside one panel ("+ 터미널", an AI's new
// terminal, a drag within the panel) stays that panel's own screen and makes
// no group. Clicking a terminal in the sidebar shows that terminal alone;
// clicking a group brings its split back. A mixed split made by dragging gets
// "그룹 N" with its name open for editing; one made another way gets a name
// without opening it. Later changes to a group's screen change that group,
// also when they leave only one panel's terminals on it.
// A terminal or panel dropped on the group section's "새 그룹" makes a group by
// hand (`made`): it can hold one terminal and stays when one is left.
// A terminal pulled out of a group into a window of its own stays the group's
// (`away`): the group keeps while it is out, and putting it back returns it there.
// Panels, their membership and colours are unchanged.
window.WhiteboxTerminalGroups = function createTerminalGroups(context) {
  const { root, t, esc, layout } = context;
  let groups = [], nextNumber = 1, editing = '', menuFor = '', armed = false, armedFrom = '', lastActive = '', lastPlace = '', lastHtml = '';
  let pressInGroups = false, namePending = false; // see the focusout listener
  let migrated = true;
  const born = new Map(); // group id -> when the person's split made it, for the "새 그룹" effect
  const BORN_MS = 2400;

  const allPanels = () => context.owners().flatMap(owner => owner.tabs.map(panel => ({ owner, panel })));
  const available = () => new Set(allPanels().flatMap(({ panel }) => layout.ids(panel.layout)));
  const panelsIn = view => [...new Set(layout.ids(view).map(id => context.panelFor(id)?.id).filter(Boolean))];
  const isSplit = view => layout.ids(view).length > 1;
  // Terminals of two or more panels on one screen: the only split that becomes a group by itself.
  const mixed = view => isSplit(view) && panelsIn(view).length > 1;
  const sameSet = (a, b) => a.length === b.length && a.every(id => b.includes(id));
  // The panel that shows a group's split: where it was made, or else the panel of its first terminal.
  function anchor(group) {
    const panels = allPanels();
    return panels.find(({ owner, panel }) => owner.id === group.ownerId && panel.id === group.panelId)
      || panels.find(({ panel }) => panel.id === context.panelFor(layout.ids(group.layout)[0])?.id);
  }
  function current() {
    const owner = context.space(), panel = context.tab(), view = context.canvasLayout();
    return owner && panel && view ? { owner, panel, view } : null;
  }
  // A group is identified by the terminals on screen, whichever panel shows them.
  const groupOf = view => groups.find(group => sameSet(layout.ids(group.layout), layout.ids(view)));
  // A group holds its screen while split, when made by hand, or while one of its terminals is out in its own window.
  const holds = (group, view) => isSplit(view) || group.made || group.away?.length > 0;
  function active() {
    const now = current();
    const group = now && groupOf(now.view);
    return group && holds(group, now.view) ? group : null;
  }
  function remove(group) { groups = groups.filter(item => item !== group); if (editing === group.id) editing = ''; }
  function adopt(group, now) { group.layout = now.view; group.ownerId = now.owner.id; group.panelId = now.panel.id; }
  function create(view, ownerId, panelId) {
    const group = { id: crypto.randomUUID(), name: `${t('그룹')} ${nextNumber}`, number: nextNumber, named: false, made: false, ownerId, panelId, layout: view };
    nextNumber += 1;
    groups.push(group);
    return group;
  }
  // A group made by splitting the screen says so: its row arrives with a short highlight.
  function announce(group) {
    born.set(group.id, Date.now());
    setTimeout(() => { born.delete(group.id); render(true); }, BORN_MS);
    return group;
  }
  // Splits saved before every split was a group become groups once, in sidebar order.
  function migrate(ids) {
    migrated = true;
    for (const { owner, panel } of allPanels()) {
      const view = layout.fit(panel.viewLayout, ids);
      if (view && mixed(view) && !groupOf(view) && groups.length < 50) create(view, owner.id, panel.id);
    }
    context.save();
  }

  // Called on every screen render. A change to a group's own screen changes
  // that group; any other split that mixes panels becomes a new group; a split
  // inside one panel stays the panel's screen. Showing one terminal alone
  // leaves groups as they are, so the group still brings its split back.
  function sync() {
    const ids = available();
    groups = groups.filter(group => {
      group.away = (group.away || []).filter(id => ids.has(id) && context.isOutside?.(id));
      const fitted = layout.fit(group.layout, ids);
      if (!fitted) return group.away.length > 0;
      group.layout = fitted;
      // The group a drop or a return continues is decided below, on the new screen.
      return group.named || holds(group, fitted) || (armed && group.id === armedFrom);
    });
    if (!migrated) migrate(ids);
    const now = current();
    if (now) {
      const split = isSplit(now.view), place = `${now.owner.id}\n${now.panel.id}`;
      let group = groupOf(now.view);
      if (armed) {
        // A drop continues the group whose screen it changed.
        group = groups.find(item => item.id === armedFrom) || group;
        if (mixed(now.view) && !group) { group = create(now.view, now.owner.id, now.panel.id); editing = group.id; announce(group); }
        if (group && holds(group, now.view)) adopt(group, now);
        else if (group && !group.named) remove(group);
      } else if (split && !group) {
        // A terminal added to or hidden from the group's screen: same group.
        const previous = place === lastPlace && groups.find(item => item.id === lastActive);
        group = previous || (mixed(now.view) ? announce(create(now.view, now.owner.id, now.panel.id)) : null);
        if (group) adopt(group, now);
      } else if (group && split) group.layout = now.view;
      lastActive = group && holds(group, now.view) ? group.id : '';
      lastPlace = place;
    }
    armed = false; armedFrom = '';
  }

  function open(groupId) {
    const group = groups.find(item => item.id === groupId), found = group && anchor(group);
    if (!found) return;
    const fitted = layout.fit(group.layout, available());
    if (!fitted) return;
    // Activate first: activating remembers the current screen into the panel,
    // which would overwrite the split when the panel is the one on screen.
    const focus = layout.ids(fitted).includes(found.panel.activePane) ? found.panel.activePane : layout.ids(fitted)[0];
    context.activate(found.owner, found.panel, focus);
    found.panel.viewLayout = found.owner.viewLayout = fitted;
    found.owner.activeSurface = found.panel.activePane = focus;
    menuFor = '';
    context.renderLayout();
  }
  // A panel or terminal dropped on a group joins its split the way "+ 터미널"
  // adds to a panel: beside the selected terminal, side by side, each next one
  // beside the one added before it. Panels and their membership are unchanged.
  // A new terminal made while the group is on screen joins it the same way,
  // beside the terminal it was split from ({ beside, axis }).
  function add(groupId, ids, { beside = '', axis = 'row' } = {}) {
    const group = groups.find(item => item.id === groupId), found = group && anchor(group);
    const live = available();
    let view = found && layout.fit(group.layout, live);
    if (!view) return false;
    const shown = layout.ids(view);
    let target = shown.includes(beside) ? beside : shown.includes(found.panel.activePane) ? found.panel.activePane : shown[0];
    for (const id of ids) {
      if (!live.has(id) || layout.ids(view).includes(id)) continue;
      view = layout.split(view, target, id, axis);
      target = id;
    }
    group.layout = view;
    found.panel.activePane = target;
    open(groupId);
    context.save();
    return true;
  }
  // A terminal or panel dropped on "새 그룹": a group of those terminals, one is
  // enough, with its name open. The same terminals never make a second group.
  function make(ids) {
    const live = available(), list = [...new Set(ids || [])].filter(id => live.has(id));
    if (!list.length) return false;
    let view = { id: list[0] };
    for (let index = 1; index < list.length; index++) view = layout.split(view, list[index - 1], list[index], 'row');
    let group = groupOf(view);
    if (!group) {
      const panel = context.panelFor(list[0]), found = allPanels().find(item => item.panel.id === panel?.id);
      if (!found || groups.length >= 50) return false;
      group = announce(create(view, found.owner.id, found.panel.id));
      editing = group.id;
    }
    group.made = true;
    open(group.id);
    context.save();
    return true;
  }
  // The group a terminal belongs to: the one on screen, else the newest one holding it.
  function holding(id) {
    const on = active();
    if (on && layout.ids(on.layout).includes(id)) return on;
    const live = available();
    return [...groups].reverse().find(group => layout.ids(layout.fit(group.layout, live)).includes(id)) || null;
  }
  function rename(groupId, value) {
    const group = groups.find(item => item.id === groupId);
    const name = String(value || '').replace(/\s+/gu, ' ').trim().slice(0, 40);
    if (group && name && name !== group.name) { group.name = name; group.named = true; }
    editing = '';
    render(true); context.refreshNav(); context.save();
  }
  // Ungrouping keeps every terminal and panel. A split is always a group, so
  // the screen that showed it goes back to one terminal.
  function dissolve(groupId) {
    const group = groups.find(item => item.id === groupId), found = group && anchor(group);
    groups = groups.filter(item => item.id !== groupId);
    menuFor = '';
    if (found) {
      const ids = layout.ids(group.layout), own = layout.ids(found.panel.layout);
      const keep = [found.panel.activePane, ...ids].find(id => own.includes(id) && ids.includes(id)) || own[0];
      const showing = context.space() === found.owner && context.tab() === found.panel
        && sameSet(layout.ids(found.owner.viewLayout), ids);
      if (keep && (showing || sameSet(layout.ids(found.panel.viewLayout), ids))) {
        found.panel.viewLayout = { id: keep };
        if (showing) { found.owner.viewLayout = { id: keep }; found.owner.activeSurface = found.panel.activePane = keep; }
      }
      // The project remembers its screen too: ungrouped while another place was
      // shown, it would bring the split back as a new group when pressed.
      if (keep && !showing && found.owner.activeTab === found.panel.id && sameSet(layout.ids(found.owner.viewLayout), ids)) {
        found.owner.viewLayout = { id: keep };
        if (layout.ids(found.panel.layout).includes(keep)) found.owner.activeSurface = found.panel.activePane = keep;
      }
    }
    lastActive = '';
    context.renderLayout();
  }

  function render(force = false) {
    const section = root.querySelector('#wbGroups');
    if (!section) return;
    const input = section.querySelector('input[data-group-name]');
    if (!force && input && document.activeElement === input) return;
    const on = active();
    const rows = groups.map(group => {
      const ids = layout.ids(group.layout), members = panelsIn(group.layout).map(id => allPanels().find(item => item.panel.id === id)?.panel).filter(Boolean);
      const swatches = members.slice(0, 4).map(panel => `<i style="--wb-panel-color:${esc(context.panelColor(panel))}"></i>`).join('');
      const label = editing === group.id
        ? `<input data-group-name="${esc(group.id)}" value="${esc(group.name)}" maxlength="40" aria-label="${esc(t('그룹 이름'))}" spellcheck="false">`
        : `<strong>${esc(group.name)}</strong>`;
      const menu = menuFor === group.id ? `<div class="wb-group-menu" role="menu"><button role="menuitem" data-group-rename="${esc(group.id)}">${esc(t('이름 바꾸기'))}</button><button role="menuitem" class="danger" data-group-dissolve="${esc(group.id)}">${esc(t(ids.length > 1 ? '분할 풀기' : '그룹 없애기'))} <small>${esc(t('터미널은 그대로'))}</small></button></div>` : '';
      const isNew = born.has(group.id);
      return `<div class="wb-group-row ${on === group ? 'active' : ''} ${isNew ? 'is-born' : ''}" data-group-row="${esc(group.id)}">
        <button type="button" class="wb-group-main" data-group-open="${esc(group.id)}" aria-current="${on === group}" ${editing === group.id ? 'tabindex="-1"' : ''}>
          <span class="wb-group-swatches" aria-hidden="true">${swatches}</span>
          <span class="wb-group-copy">${editing === group.id ? '' : label}<small>${esc(t('터미널'))} ${ids.length} · ${esc(t('패널'))} ${members.length}</small></span>${isNew ? `<span class="wb-group-born" role="status">${esc(t('그룹이 생겼어요'))}</span>` : ''}
        </button>${editing === group.id ? `<span class="wb-group-edit">${label}</span>` : ''}
        <button type="button" class="wb-group-more" data-group-menu="${esc(group.id)}" aria-label="${esc(group.name)} ${esc(t('그룹 관리'))}" aria-expanded="${menuFor === group.id}">⋯</button>${menu}
      </div>`;
    }).join('');
    // The "새 그룹" row shows while a terminal or panel is dragged (with no group too).
    const html = `<div class="wb-side-heading"><span>${esc(t('그룹'))}</span><small>${groups.length}</small></div><div class="wb-group-list">${rows}</div><div class="wb-group-new" data-new-group><b aria-hidden="true">+</b><span>${esc(t('새 그룹'))}</span></div>`;
    if (html !== lastHtml) context.motion.groups(section, id => born.get(id) || 0, { none: !groups.length }, () => { section.hidden = !groups.length; section.innerHTML = html; lastHtml = html; });
    const field = section.querySelector('input[data-group-name]');
    if (field && document.activeElement !== field && !namePending) { field.focus({ preventScroll: true }); field.select(); }
  }

  root.addEventListener('click', event => {
    const section = root.querySelector('#wbGroups');
    if (!section?.contains(event.target)) { if (menuFor && !event.target.closest('.wb-group-menu')) { menuFor = ''; render(true); } return; }
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.groupMenu) { menuFor = menuFor === button.dataset.groupMenu ? '' : button.dataset.groupMenu; render(true); return; }
    if (button.dataset.groupRename) { editing = button.dataset.groupRename; menuFor = ''; render(true); return; }
    if (button.dataset.groupDissolve) { dissolve(button.dataset.groupDissolve); return; }
    if (button.dataset.groupOpen && editing !== button.dataset.groupOpen) open(button.dataset.groupOpen);
  });
  root.addEventListener('keydown', event => {
    const input = event.target.closest?.('input[data-group-name]');
    if (!input || event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); rename(input.dataset.groupName, input.value); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); editing = ''; render(true); }
  });
  // A press in the groups list while a name is typed keeps the name once that
  // press ends. Kept at focusout, the list was written again between the press
  // and its release, so the button under the pointer was replaced and its click
  // (the ⋯ menu, another group) never came.
  root.addEventListener('pointerdown', event => { pressInGroups = Boolean(root.querySelector('#wbGroups')?.contains(event.target)); }, true);
  root.addEventListener('focusout', event => {
    const input = event.target.closest?.('input[data-group-name]');
    if (!input || editing !== input.dataset.groupName) return;
    const id = input.dataset.groupName, text = input.value;
    if (!pressInGroups) { rename(id, text); return; }
    namePending = true;
    let done = false;
    const keep = () => {
      if (done) return;
      done = true;
      window.removeEventListener('pointerup', later, true); window.removeEventListener('pointercancel', later, true);
      namePending = false;
      if (editing === id) rename(id, text);
    };
    // After the click that ends the press has been handled.
    const later = () => setTimeout(keep, 0);
    window.addEventListener('pointerup', later, true); window.addEventListener('pointercancel', later, true);
  });

  // X on a pane of the group on screen: that terminal leaves the group (a
  // named group keeps its last terminal; an unnamed one goes with its split).
  // Call after arm(), before the screen changes.
  // With { away: true } the terminal went out into its own window: the group
  // keeps it (and itself) until it comes back. Returns the group it left.
  function hide(id, { away = false } = {}) {
    const group = active();
    if (!group || !layout.ids(group.layout).includes(id)) return '';
    if (away) group.away = [...new Set([...(group.away || []), id])];
    const rest = layout.remove(group.layout, id);
    if (!rest && away) return group.id;
    if (!rest || !holds(group, rest) && !group.named) { remove(group); armedFrom = ''; return ''; }
    group.layout = rest;
    return group.id;
  }
  // A terminal back from its own window goes back into the group it left:
  // that group's screen is shown, and the next screen change continues it.
  function rejoin(groupId, id) {
    const group = groups.find(item => item.id === groupId);
    if (!group || !anchor(group)) return false;
    if (active() !== group) open(group.id);
    if (active() !== group) return false;
    group.away = (group.away || []).filter(item => item !== id);
    armed = true; armedFrom = group.id;
    return true;
  }

  return {
    sync, render, active, holding, open, add, make, rename, dissolve, hide, rejoin,
    // Whether a group holds this split, i.e. showing it would not make a new group.
    owns: view => isSplit(view) && Boolean(groupOf(view)),
    mixed,
    // A terminal joined a group's split while that screen was not shown (an AI
    // made it in the panel): the group takes it in, as it does on screen.
    follow(before, after) {
      const group = isSplit(before) && groupOf(before);
      if (group && isSplit(after)) group.layout = after;
    },
    // While a name is being typed, the workspace must not move focus to a terminal.
    editing: () => Boolean(editing),
    // The next split change comes from the person (a drag or an arrange), not a restore.
    arm() { armed = true; armedFrom = active()?.id || ''; },
    serialize() { return { nextNumber, migrated: true, groups: groups.map(({ id, name, number, named, made, away, ownerId, panelId, layout: view }) => ({ id, name, number, named, made, away: away?.length ? [...away] : undefined, ownerId, panelId, layout: view })) }; },
    restore(saved) {
      // State saved before every split was a group (none, or 2.0.41) is migrated once.
      migrated = saved?.migrated === true;
      if (!saved || typeof saved !== 'object') return;
      nextNumber = Math.max(1, Math.min(10000, Number(saved.nextNumber) || 1));
      groups = (Array.isArray(saved.groups) ? saved.groups.slice(0, 50) : []).filter(group => group && typeof group.id === 'string'
        && typeof group.name === 'string' && typeof group.ownerId === 'string' && typeof group.panelId === 'string' && group.layout)
        .map(group => ({ id: group.id, name: group.name.slice(0, 40), number: Number(group.number) || 0, named: group.named === true, made: group.made === true, away: Array.isArray(group.away) ? group.away.filter(id => typeof id === 'string').slice(0, 20) : [], ownerId: group.ownerId, panelId: group.panelId, layout: group.layout }));
    },
  };
};
