'use strict';
// The Claude accounts a chat can run on, for the picker in a message box's row
// (chat-controls.js): the new-chat screen (chat-start.js) and the chat panes
// (terminal-chat.js). The list is the one Settings › 연결 shows
// (usage-gauges.js); a profile hidden there is not offered here.
window.WhiteboxChatAccounts = function createChatAccounts({ t }) {
  const usage = window.WhiteboxUsage;
  const all = () => {
    const list = usage.data()?.providers?.claude?.profiles;
    return (Array.isArray(list) ? list : []).filter(item => item && typeof item.id === 'string');
  };
  const offered = () => all().filter(item => item.hidden !== true);
  const find = id => all().find(item => item.id === id) || null;
  const nameOf = (id, known = '') => { const item = find(id); return item ? item.name || t('기본 프로필') : known; };
  const signedOut = item => item?.reason === 'login-required';
  // There is something to choose. One account: nothing changes on screen.
  const several = () => offered().length > 1;
  // The account a new chat uses: the one picked last while it can be used, else
  // the default one, else the first that can. '' leaves it to `claude` itself.
  function forNewChat(picked) {
    const usable = several() ? offered().filter(item => !signedOut(item)) : [];
    return (usable.find(item => item.id === picked) || usable.find(item => item.isDefault) || usable[0])?.id || '';
  }
  const rows = () => offered().map(item => ({ id: item.id, name: item.name || t('기본 프로필'),
    note: signedOut(item) ? t('다시 로그인해야 쓸 수 있어요 · 누르면 로그인 터미널이 열려요') : item.folder || '' }));
  return { all, offered, find, nameOf, signedOut, several, forNewChat, rows };
};
