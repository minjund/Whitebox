'use strict';
// The very first screen: start in the chat view or the terminal view. It is
// shown once, in the canvas, until one is picked (terminal-workspace.js owns
// the mode and what is saved); the switch in the status row changes it later.
(() => {
  // LoadToAgent 1.6 and Whitebox 1.7 wrote this at every start and this app never
  // does, so it marks a profile from before the workspace had its own key.
  const OLDER_APP_KEY = 'whitebox:dashboard-preferences:v2';
  const olderApp = () => { try { return localStorage.getItem(OLDER_APP_KEY) !== null; } catch { return true; } };

  window.WhiteboxFirstRunChoice = function createFirstRunChoice({ choose }) {
    const node = document.createElement('section');
    node.className = 'wb-first-run'; node.tabIndex = -1;
    node.setAttribute('aria-labelledby', 'wbFirstRunTitle'); node.setAttribute('aria-describedby', 'wbFirstRunNote');
    // Korean source words, like chat-start.js. The pictures say nothing the words do not.
    window.WhiteboxWorkspaceI18n.mount(node)`<div class="wb-first-run-body"><h2 id="wbFirstRunTitle">어떤 화면으로 시작할까요?</h2>
      <div class="wb-first-run-cards">
        <button type="button" data-first-run="chat" aria-labelledby="wbFirstRunChat" aria-describedby="wbFirstRunChatText">
          <span class="wb-first-run-picture is-chat" aria-hidden="true"><i class="is-me"></i><i class="is-ai"><b></b><b></b><b></b></i><i class="is-box"><b></b></i></span>
          <strong id="wbFirstRunChat">채팅 화면</strong>
          <span id="wbFirstRunChatText">메시지를 써서 Claude나 Codex에게 일을 맡겨요. 답변도 대화로 보여요.</span></button>
        <button type="button" data-first-run="terminal" aria-labelledby="wbFirstRunTerminal" aria-describedby="wbFirstRunTerminalText">
          <span class="wb-first-run-picture is-terminal" aria-hidden="true"><code>$ git status</code><i></i><i></i><code>$ claude<b></b></code></span>
          <strong id="wbFirstRunTerminal">터미널 화면</strong>
          <span id="wbFirstRunTerminalText">셸을 열고 명령어를 직접 입력해요. claude, codex도 여기서 실행해요.</span></button>
      </div>
      <p id="wbFirstRunNote">나중에 아래쪽의 ‘터미널 / 채팅’ 버튼으로 언제든 바꿀 수 있어요.</p></div>`;
    node.addEventListener('click', event => {
      const card = event.target.closest('[data-first-run]');
      if (card) choose(card.dataset.firstRun);
    });
    window.addEventListener('whitebox:locale-changed', () => window.WhiteboxWorkspaceI18n.translate(node));
    return {
      node,
      // `fresh`: this profile has no saved workspace. A profile that has one is
      // asked again only when it was left without picking.
      wanted: ({ fresh, saved, sessions, workspaces }) => !sessions && !saved.trash?.length
        && (fresh ? !workspaces && !olderApp() : saved.startChoice === 'pending'),
      // The screen takes the focus, not a card, so a stray Enter picks nothing.
      focus() { requestAnimationFrame(() => { if (node.isConnected && document.activeElement === document.body) node.focus({ preventScroll: true }); }); },
    };
  };
})();
