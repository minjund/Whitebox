# Changelog

Notable user-facing changes are documented here. Release tags and generated
GitHub release notes remain the authoritative version history.

## 2.33.0 - 2026-12-31

- New Settings > Labs, with "Policy links in answers" (off by default). When on, an answer in which the AI changed code no longer has a "Show the code" button: once the answer is done, the words that talk about a changed rule become a dotted link, and hovering shows the rule and the code that makes it true; a click keeps the card open. Changes the words do not mention are listed in one small line under the answer. Each such answer sends its changed code to the explaining AI; links made once come back after a restart without asking again.
- The chat's "/" list shows every command and skill again: the list was cut at 80, so later ones (such as `team-setup:start` or `word-doc:*`) never appeared. Skills linked into `~/.claude/skills`, skills a plugin lists in its manifest, plugins named differently from their folder (`Notion:`), and Claude's bundled skills (`/loop`, `/code-review`, `/simplify`…) are listed, and multi-line descriptions are shown instead of `|` or `>`.
- The built-in commands in that list now match the current Claude Code and Codex: commands such as `/reload-plugins`, `/reload-skills`, `/btw`, `/plan`, `/goal`, `/rename` and `/tasks` (Claude), and `/plan`, `/fork`, `/skills`, `/plugins` (Codex) were missing, and removed ones (`/vim`, `/pr-comments` in Claude; `/approvals`, `/undo` in Codex) are gone.

## 2.32.0 - 2026-12-30

- "Show the code" also reads changes the AI made outside the terminal's folder when they are inside the git repository that holds them (a worktree or a sibling project). Temp folders, dot-folders and Library in the home folder, and the home folder itself stay out.
- When changes are left out, the chat now lists each file with the reason (outside the folder and its repository, a sensitive file, a secret value, too large).
- Code that only names a secret (`password = req.body.password`, `apiKey = process.env.API_KEY`) is no longer taken for one; only values written into the code are left out. Code files such as `secret.js` or `id_map.js` are no longer blocked by name.

## 2.31.0 - 2026-12-29

- Settings › Theme adds Liquid Glass, macOS transparency controls, and five color themes for the workspace and its terminals. (#287)
- The phone web app can move chats to the computer's Trash, restore archived records, and delete them permanently after confirmation.
- Update Electron to 45.8.2. (#281)

## 2.30.0 - 2026-12-28

- Under a chat answer that changed code, "Show the code" lists the product rules those changes make true. Hovering a rule, or the answer's words about it, shows the lines that make it true as the file has them now. The changed code is sent to a separate short request on the chat's own account; files outside the folder and secrets are left out. (#286)

## 2.29.1 - 2026-12-28

- "Stop and send" no longer reports that the AI already took a message Claude was still holding. (#282)
- The group menu's "Remove group" responds to a press again, and pressing the group menu while naming a new group opens it and keeps the typed name. (#284)

## 2.29.0 - 2026-12-28

- Choose a supported permission mode and Claude account when starting a chat. Codex plans are shown in the chat. (#277)
- Restore Claude and Codex launchers in installed builds. (#277)
- Center the Settings close icon and make the Settings heading draggable. (#277)

## 2.28.0 - 2026-12-27

- Settings › Connections separates Claude and Codex and lets you hide or show individual Claude profiles. (#271, #273)
- Open an attached image from the chat composer in a larger preview. (#272)
- Choose a Claude account when starting a chat and switch accounts in supported running chats while keeping the conversation. (#275)

## 2.27.0 - 2026-12-27

- The workspace path, Terminal / Chat switch, and light/dark button are at the top of the main window. The theme button stays visible when the sidebar is hidden. (#265)
- The sidebar slides together with the workspace. Chat starts, menus and changing pane layouts have transitions that respect reduced motion. (#265)
- Workspace icon buttons share two square sizes and keep their icons centered. (#268)

## 2.26.0 - 2026-12-26

- On first launch, choose chat or terminal view. Start Claude or Codex chats with a first message and choose the model, reasoning effort and speed from the chat interface. (#254)
- The main window removes the title and top bars. Workspace controls remain available in the sidebar and status row. (#257)
- Source checkouts run as Whitebox Dev with a separate app identity and profile. (#258)
- Update node-pty, Electron and the packaging tools. (#182, #218)

## 2.25.0 - 2026-12-25

- Settings › Connections shows the 5-hour and weekly limits, and when each starts over, for every Claude profile on this computer and for Codex. Profiles (`~/.claude`, `~/.claude-<name>`) are found by themselves, new ones too; a folder with no Claude login is not listed. Claude's login lasts only hours and Whitebox never renews it, so a profile left unused shows its last values with their age, or says it could not be read. A profile whose login can no longer renew itself is marked "Sign in again", with a button that opens a terminal running Claude's own sign-in for that profile. The chat's usage gauge now shows the profile that terminal runs on, and no account limits when that is unknown; it used to show the default profile's. (#253, by Mr-DooSun)
- Changing between light and dark spreads from the button that was pressed, as a circle over the whole window, open Settings and terminals included; pulled-out windows follow. Clicks and typing go on meanwhile. Button text no longer becomes unreadable for a moment. (#251, by Mr-DooSun)
- Changes on screen are shown with short, calm motion (mostly 0.12-0.24 seconds) in the main window, the chat, Settings, pulled-out windows, the notification popup, the tray popover and the phone page: things arrive, slide to their new place and fade when they go, the mark of the selected row travels, counts roll, sections open in height, and buttons sink when pressed. Clicks, typing and closing never wait for it, a refresh does not play it again, and the system's reduced-motion setting turns it off. (#251, by Mr-DooSun)
- In the chat, reading further up stays where it is when a new message arrives below. Before, the text moved up by the height of that message. (#251, by Mr-DooSun)
- A Claude profile on macOS whose keychain item is not found under its folder's name is no longer called signed out; it could offer a second sign-in to a profile still signed in.

## 2.24.0 - 2026-12-25

- Changing the language in Settings translates the window in place. Before, the window reloaded: Settings closed and the screen started over. Terminals, panes and their processes stay as they are (#241, by Mr-DooSun).
- Drop-downs in Settings stay beside their labels in narrow windows and fit their longest choice; the Interface font choice was cut before (#241).
- In the light theme terminals are light too, in the main window and in their own windows. They used to stay black. Switching the theme recolors running terminals at once, text already printed included. Codex asks for the colors only when it starts, so Whitebox repaints the dark boxes of a running Codex itself. A plain shell is drawn exactly as it writes, in both themes (#245, by Mr-DooSun).

## 2.23.2 - 2026-12-24

- In Settings → Remote, the opened "SSH로 연결하기 (고급)" section no longer folds by itself within about 5 seconds. The 5-second refresh now redraws only when something changed, and keeps the section open when it does (#243, by Mr-DooSun).

## 2.23.1 - 2026-12-23

- A terminal pulled out of a group into its own window goes back into that group when its window is closed or it is dropped back on the screen, also when another screen was shown meanwhile. Before, the group lost it (a group of two went away) and putting it back made a new group.

## 2.23.0 - 2026-12-23

- A terminal in its own window can be pinned above every other window, other apps' too: the pin at the right of its header. Press it again to unpin. A pinned window opens pinned again after a restart; closing or docking it forgets the pin.
- When Claude gives up on a turn and writes its own error as the reply, the chat no longer keeps saying the AI is writing its answer. The turn ended; a retry or a new message is work again.
- When Claude refuses a session that belongs to another account, the chat says so in a note: Claude sent nothing, and the next message only picks the account (Claude does not pass it to the AI), so send it again after.

## 2.22.0 - 2026-12-23

- Dragging a terminal shows it coming off: a small copy of its pane follows the pointer, and past the main window's edge its own window appears under the pointer before you let go. Bring it back inside and the window goes away again.
- A terminal you read as chat stays chat in its own window. Its header has the same chat switch, and the chat works there as in the main window (sending while the AI works, stop and send, files, question cards, the model chip, the / list, the usage gauge). Closing the window or docking it keeps the view you chose.
- A terminal in its own window kept being read for the phone and the chat, but that screen was then dropped; they now see it current.
- After /clear the chat no longer keeps saying the AI is working when a background shell or helper AI from before is still running. The new conversation has nothing asked yet, so it is not work.
- Links open in the default browser: ⌘-click (Ctrl-click) on a web address in a terminal used to do nothing, and in the chat only https addresses were links. http addresses (a local dev server such as http://localhost:3000) and addresses in backticks are links now too.

## 2.21.0 - 2026-12-22

- A terminal can be pulled out of the main window into a window of its own: drag its header outside the main window and let go. The window holds only that terminal and its title bar; the AI keeps running, and chat, reviews and the phone still follow it.
- Closing that window puts the terminal back where it was. Dragging the window's title bar over a panel in the main window docks it there, with a mark showing where it will land. A double click on the title bar maximizes the window.
- A pulled-out window opens again where it was after Whitebox restarts (on a screen that is still connected). The sidebar marks such a terminal with ↗.

## 2.20.0 - 2026-12-22

- A new session made from the phone starts without stopping: Whitebox answers the AI's first "Trust this folder / repository?" question when the AI runs in the panel's own folder (a question that also grants the home folder still asks), and Codex started by Whitebox skips its "Update available" screen. The same applies to sessions started on the computer.
- The first message can be written and sent while the AI is still starting; it waits as "AI가 켜지면 보낼게요" and goes in once the AI is up.
- A "/" command sent from the chat while the AI worked looked as if it never ran: the command disappeared from the chat once Claude ran it. It now stays as your message, and a command that prints something (such as /context) shows its output under it.
- The phone's "백그라운드에서 N개 돌고 있어요" card no longer drops for a moment when one check cannot tell what is running; it keeps the last list for up to a minute. A conversation started right after the AI's log folder first appeared is noticed at once instead of up to a minute later, so the card shows from the start.

## 2.19.1 - 2026-12-22

- A chat message sent with an image while Claude worked showed twice, and stayed "AI가 틈이 나면 읽어요" after Claude had already read and answered it (so it looked unsent and was sent again). It now shows once and leaves that line as soon as Claude takes it in, on the computer and on the phone.
- A message waiting to be sent no longer blinks: its line and its "멈추고 보내기 / 취소" buttons stay put while the computer tries it again.

## 2.19.0 - 2026-12-17

- The chat (on the computer and the phone) shows the model the conversation uses now, as a chip ("Haiku 5.5", "gpt-6.1-sol · high"). Pressing it opens the AI's own model menu as the choice card, so the model is changed from the chat without typing /model. The chip waits while the AI works or asks something.
- A claude typed by hand in a Whitebox zsh terminal now runs through Whitebox again, so it gets the reply-language guidance and the panel tools. A login zsh profile that put its own folders first (Homebrew, ~/.local/bin) had moved Whitebox's launcher behind the real claude, which is why answers sometimes came back in English to a Korean message. Terminals opened before the update keep their old PATH until they are opened again.

## 2.18.0 - 2026-12-17

- The chat's usage line now says when each limit starts over, beside its gauge ("5시간 12% 3시간 20분 뒤 초기화"); before it showed only on hover. The countdown moves on while the chat is idle. In a very narrow pane only the 5-hour reset stays.
- A /clear (/new, /reset, /resume) sent from the phone no longer stays as a "보냈어요" bubble under the "여기서 새 대화를 시작했어요" line: it goes when that line comes, as on the computer.

## 2.17.1 - 2026-12-16

- A group is made only when you mean it: by dropping a terminal or panel on "새 그룹", or by putting terminals of two or more panels on one screen. A split inside one panel ("+ 터미널", a terminal an AI made, a drag within the panel) no longer turns into "그룹 N"; it stays that panel's own screen and comes back when you open the project. Groups made before stay as they are.
- "여기서 새 대화를 시작했어요" no longer shows up in the middle of one conversation. Claude sometimes goes on in a new log that starts with a copy of the conversation so far (after /login, and at times during work); the chat took each copy for a new conversation, drew the line there and could show earlier messages twice. A copy is now read as the same conversation; /clear still draws the line.

## 2.17.0 - 2026-12-16

- ↑ in the chat's message box brings back what was sent before, newest first, as in the AI's own input; ↓ goes forward again, and past the newest the box is empty. It works from an empty box and from the first line, so moving inside a long message is unchanged.
- The phone answers a question the AI asks while Whitebox's question popup holds it: its options are buttons (ticked ones marked on a multi-select question), with "답 보내기" when more than one pick is needed. Before, the phone showed "작업 중" and nothing to answer with until the popup let the question go (up to 9 minutes).
- The phone's number keys follow the question on the screen: a question with four or more numbered options gets keys up to that number (at most 9). Before, only 1-3 were offered, so a fourth option could not be picked. A multi-select question shown by the AI itself is answered with its own option buttons and "다음 질문으로".
- A /clear (or /new, /reset) sent from the chat leaves its "보냈어요" bubble as soon as the "여기서 새 대화를 시작했어요" line comes. Before, the bubble stayed under that line until the command's job ended.
- After Claude's /login says "Login successful. Press Enter to continue", Whitebox presses that Enter itself. The chat took the screen for a question and held every message behind it, so nothing it sent reached Claude.

## 2.16.0 - 2026-12-15

- Work the AI left running on its own (a helper AI, a background command, a monitor) gets its own card in the chat, on the computer and on the phone: "백그라운드에서 N개 돌고 있어요", each with its kind, task and time. The phone list and its summary say "백그라운드" for such a terminal.
- The chat no longer says "작업 중" after Claude's answer is over while only helper AIs it launched in the background still run. Claude keeps its session "busy" then, and the helper list under its input box looked like work; the answer's own turn-end record now decides. The same fix ends the phone's "작업 중" in that case.
- A helper AI that stopped while its own background work still runs is no longer counted as finished, so it stays in the background list until that work ends.
- Text selected in the chat while the AI works stays selected, so it can be copied. Before, the chat redrew all of its rows about once a second while a command ran, which dropped the selection and left the copy empty.
- Opening or closing a row in the chat (the earlier conversation summary, a tool row) keeps that row where it is on screen. Before, the chat kept its distance from the bottom instead, so opening the summary threw the view past it by the summary's whole height, and closing it threw it back.

## 2.15.0 - 2026-12-14

- The phone chat answers a question with choices by its own words. When Claude asks whether to trust a new folder ("No, exit" / "Yes, I trust this folder"), the phone shows those rows as buttons; tapping "Yes, I trust this folder" starts the session. Before, only number keys and Enter were offered: the numbers did nothing on that menu, and Enter took the marked "No, exit", so Claude quit and the new session never started. ↑ and ↓ keys were added for other menus.
- On macOS the Dock icon keeps the rounded shape macOS gives it when Whitebox starts. Before, it turned into a plain square once the app was running.

## 2.14.0 - 2026-12-11

- The phone chat can attach files and photos. The + button next to the input opens the phone's picker (photo library, camera or files); up to 10 files of 20MB each show as previews above the input and can be removed. On send they go up to the computer and are saved where desktop chat attachments go, and their paths are added to the message, so Claude or Codex opens them (an image as an image), as with the desktop chat.

## 2.13.7 - 2026-12-10

- The phone list is easier to scan. Each project is a bold heading with how many of its AIs are working, and its panels sit under it in small text; panels outside a project gather under "프로젝트 없음". A working AI has a blue edge and a "작업 중" chip with how long it has been at it ("3분째"), one waiting for your answer has an amber edge and a "답을 기다림" chip, and idle or finished ones are dimmed. A line at the top counts what is working and what is waiting. Rows keep the computer's order.

## 2.13.6 - 2026-12-09

- Choosing an answer in the chat right after the AI's question appears works the first time. Main checks the question on its own copy of the terminal screen, which is refreshed about once a second, so a quick click could fail with "승인 요청이 바뀌었거나 처리되었습니다". The chat now refreshes that copy and tries once more.
- Includes the 2.13.5 change below. 2.13.5 was tagged but not published: its release build stopped on a test that raced on the slower Intel Mac runner.

## 2.13.5 - 2026-12-09 (not published)

- The top-right 터미널/채팅 switch lights neither button while the AI terminals on screen are a mix of chat and terminal. 터미널 used to stay lit, and pressing it did nothing, so the chat panes stayed chat. Now pressing 터미널 turns every AI terminal on screen into a terminal and 채팅 turns them all into chat. Plain shells, which cannot be shown as chat, do not count.

## 2.13.4 - 2026-12-09

- Pressing a project in the sidebar no longer makes a group you never made. If a group was ungrouped ("분할 풀기") while another project or panel was on screen, the project still remembered the old split, and pressing it brought the split back as a new "그룹 N". The same happened when an AI opened a terminal in a panel that was not on screen. Now a project or panel opens its split only when a group holds it; otherwise it shows its selected terminal alone, as pressing a terminal does. A terminal an AI adds to a group's panel off screen joins that group.

## 2.13.3 - 2026-12-08

- Chat: a long message you paste or send shows in full again. Since 2.13.1 a message over 8 lines or 800 characters showed only its first two lines and a "[붙여 넣은 글 +N줄]" chip, and shorter messages over 240px were cut with "더 보기". Now every message you sent shows whole in its bubble, with nothing to press, on the computer and the phone.

## 2.13.2 - 2026-12-08

- Terminals reconnect when the terminal host's socket file disappears. If that file in the temp folder was deleted while the host kept running, Whitebox could no longer reach its terminals: "명령창에 연결하지 못했습니다: connect ENOENT …/whitebox-501-….sock", and an update stopped at the same error. The host now puts the file back within 5 seconds and the app reconnects to the same terminals. The same holds for the outside-terminal bridge and for the socket the phone page and whitebox tools use. A host from 2.13.1 or earlier cannot do this: if it is already in that state, quit "Whitebox Terminal Host" in Activity Monitor once (open terminals close) and Whitebox starts a new one.

## 2.13.1 - 2026-12-07

- Chat: the AI's question is easier to read. The card no longer sits on an amber wash: the question is at the chat's own size (15px, it was 13.5px), each option's label stands out and its description is 13px (was 11.5px) and darker in the light theme (contrast 3.4:1 → 6.6:1).
- Chat: the context, 5-hour and weekly gauges no longer overlap in a narrow window. A gauge used to shrink below its own text and paint over the next one; now a narrow chat shortens the bars, then drops them, then puts the gauges on two lines.
- Chat: a long message you paste shows short, the way the terminal shows it ("[Pasted text #1 +24 lines]"): its first two lines and a "[붙여 넣은 글 +22줄]" chip. The chip opens the whole text, and copy still takes all of it. This is for messages over 8 lines or 800 characters, on the computer and the phone.

## 2.13.0 - 2026-12-07

- Chat: everything the AI said stays. When the answer came, what the AI said along the way was folded away with the tool calls. Now those lines stay where they were, in full (no two-line limit). Only the tool calls are folded.
- Chat: open a tool row to see the whole command and what the tool printed ("결과"). Claude's thinking shows as a "생각" row when Claude saved its words. The full text loads when you open the row, so the chat stays as light as before.
- Chat: a long message is shown whole. Claude messages over 12,000 characters were cut with "…", on the computer and the phone.
- Chat: rows already on screen stay when many new rows arrive. They used to slide off the top while the AI worked.
- Chat: your message no longer shows twice. A send could be reported as failed even though it reached the AI. That left a "보내지 못했어요" copy next to the real message, and "다시 보내기" sent it to the AI a second time. The copy now goes away once the AI has the message, and the phone's retry checks the same send instead of sending again.

## 2.12.1 - 2026-12-04

- Chat: after 멈춤 the turn shows "여기서 멈췄어요" instead of "[Request interrupted by user]" as a message from you, and Claude's restored request is taken out of its input box so the next chat message is not added to it. Text in Claude's input box is never typed onto: the message waits, with "그 글 지우고 보내기".
- Chat: no spinner while Claude waits on a menu or a question (such as /model); a "! command" shows its output instead of raw tags; a /command or ! command no longer stays as "sent while working" after it ran.
- Chat: a permission prompt shows what it is about (the command), Codex's prompts read their question, and a wait the chat cannot read shows the terminal's last lines with 1, 2, 3, Enter and Esc.
- Chat: on a 1x display (an external monitor) the chat's text is a little heavier and its faint text a little brighter, and its scrolling log is opaque. Reported as a grey film on external monitors; the cause is not confirmed.

## 2.12.0 - 2026-12-04

- Chat: a question the AI asks shows in the chat with its options as buttons: Claude's question (AskUserQuestion) and permission choices drawn in the terminal, Codex's edit approval, and a question Whitebox's own popup holds. A message sent while a question is open in the terminal waits until it is answered.
- Chat: Claude's sign-in, account and other dialogs show in the chat too ("This session belongs to another account", a custom API key, /login): the choices as buttons, the sign-in page's address, and a box for its code, which is kept nowhere. A chat message waits while one is open.
- Chat: "보내기 취소" under a message sent while Claude works and still holds it in its queue: the message comes back to the composer and Claude never reads it.
- Chat: what the AI says while it works is a small line with a dot, two lines tall until opened, and its answer stands apart under a rule. A finished turn still folds it.
- Chat: a message sent while Claude works shows at once and stays until Claude reads it, wherever it was sent from (the terminal, the phone, before a reload). It was shown only once Claude had read it, and a message sent from the chat left after 2 or 15 minutes.
- Chat: the working line says what the AI is doing in one phrase ("파일 읽는 중", "명령 실행 중") with the elapsed time, instead of "작업 중".
- Chat: the usage gauges stay. Claude's account usage answered "too many requests" (429) and the 5-hour and weekly gauges disappeared; the last values now stay with their age, the endpoint is asked at most every 3 minutes and not before its Retry-After, and a conversation without a size yet shows "–" for its context.
- Chat: the "/" button and the "/" in the composer's hint are gone; typing "/" still opens the list of commands and skills.
- Sidebar: a terminal (one is enough) or a panel dropped on "새 그룹", which shows in the group section while dragging, makes a group. It stays when one terminal is left.

## 2.11.0 - 2026-12-03

- Chat: a message with an attached image is sent. Claude turned the pasted image path into "[Image #1]" while reading the file and dropped the Enter that came with it, so the message sat in its input box although the chat said it was sent; Enter now follows once the image is in.
- Chat: the usage above the composer is three gauges (context, 5-hour, weekly), amber from 70% and red from 90%; the reset time is on the gauge.
- Chat: the composer's button while the AI works is "멈춤" (stop the turn). "멈추고 보내기" moved under a message sent while the AI works: the turn stops and that message goes in at once.
- Chat: "작업 중" is a plain line with the elapsed time and what the AI is doing in words, instead of a pill with the last tool's target ("log"); the folded work line of an answer is easier to read.
- Chat: the AI's suggested next prompt shows in the empty composer and Tab takes it. Switching between terminal and chat carries what was being typed to the other view.
- Sidebar: "확인할 답" opens a list of the terminals with an answer to check, each with its last request and the start of the answer.
- Sidebar: idle-session cleanup counts 3 days instead of a week and sits right above the trash.

## 2.10.0 - 2026-12-03

- Chat: above the composer, how full the conversation's context is and the 5-hour and weekly limits with the time to their reset, for Claude and Codex. Context comes from the conversation's own log; Claude's limits from the account's usage (read at most once a minute), Codex's from the limits its own log recorded.
- Chat: a Claude reply that has ended is no longer shown as "작업 중" when a Stop hook ran and a background shell is still open. The hook's own record sat between the answer and the turn end, so the end was never seen.
- Chat: a message that reached the AI is no longer marked "보내지 못했어요 · AI 세션이 종료되거나 바뀌었습니다" because one process scan missed the AI. Only a different AI process, or one gone for 30 s, ends it.
- Chat: the log keeps its place (the latest message, or where the reader scrolled to) through panel switches, a terminal added beside it, window or split resizes and a locked screen coming back, and it no longer scrolls sideways.

## 2.9.4 - 2026-12-03

- Chat: a message over 8000 characters is sent. It stayed in the composer, with a notice only at the top of the window; the desktop and phone chat now take up to 60000 characters.
- Chat: a terminal whose first message was a long chat message is named by its words, not `<pasted_content id="…">`.
- Performance: a terminal pane without the input no longer redraws itself twice a second for its blink timer (its cursor stays hidden, as before). With four idle Claude terminals the window's own CPU halved and the GPU process dropped by about 70 %.
- Performance: while an AI writes, the chat reads only the new lines of its transcript for messages typed mid-turn instead of rescanning up to 16 MB each time.
- Release: the Intel Mac update check runs beside the Apple silicon one instead of inside the build, so a release and PR checks finish sooner. No check was removed.

## 2.9.3 - 2026-12-02

- Phone and chat: a Claude that runs another AI as a tool (`claude -p`, `codex exec`, a test Whitebox) is no longer lost. The outer Claude was taken for a launcher of the inner one, or the terminal looked like it had two AIs, so the phone showed it as idle or off and said its conversation log was not found. The outermost AI in a terminal is now its AI.
- Phone and chat: when the AI's own log is out of sight for a moment (Claude rewriting its session file, an idle Codex after Whitebox restarts), the transcript that terminal used last is read instead of "log not found". One missed look no longer turns the phone chat off.
- Terminal state: a pane whose screen missed a refresh takes its state from the AI's own log instead of "unknown"; the phone shows a state it cannot tell as "확인 중", never as idle.
- Phone: the computer bar stays. A computer that stops answering is listed as not connected, and while this computer cannot be reached the phone still lists the others, so another computer can be opened.

## 2.9.2 - 2026-12-01

- Terminal: stays sharp when the window moves between a 1x monitor and a Retina 2x one. After the window had been resized once, the display scale could change with no event and the terminal kept the picture drawn for the old scale, stretched and blurry, until its pane resized. The scale is now also checked twice a second; on a change every terminal redraws and refits its columns.
- Terminal: at fractional scales (Windows 125/150 %, zoom) the canvas no longer loses a device pixel and stretches.

## 2.9.1 - 2026-12-01

- Sidebar: a terminal let go on another panel in the sidebar now moves into that panel. It joins that panel's roster for the panel tools (`whitebox_panel`, list/ask) and takes its colour; the drop shows "이 패널로 옮기기". Drops on the screen still only arrange it there. When the panel's terminal is already on screen (also in a shared view of two projects) the screen is kept.
- Sidebar: the "+ 새 패널" chip on a project row has an opaque fill. On a long project name the name's letters showed through the chip.

## 2.9.0 - 2026-12-01

- Chat from the first conversation: a chat (desktop and phone) scrolls back to the first conversation in its terminal. Earlier rows load as the chat reaches the top, 150 at a time, and the reader stays in place; the 8 MB / 150-row limits are gone. Transcripts the same terminal used before (/clear, a restarted Claude or Codex) follow behind a "new conversation" line; Whitebox records each terminal's transcripts from this version on (terminal-logs.json), so ones from before the update are not linked.
- Phone page: several computers. The list shows this user's other computers in the tailnet whose Whitebox phone page is on; tapping one opens that computer's page (it admits the phone by the same Tailscale-user rule). A computer checking for the page is not listed as a connected phone.
- Release workflow: the workspace check waits for a new terminal's shell PID before using it (Windows runners read null right after creation).

## 2.8.0 - 2026-11-30

- Mixed split view: when terminals from more than one project share the screen, each terminal header starts with its project (the sidebar's initial square and the name in bold), then the task title. The panel colour still washes the header.
- Sidebar: hovering a project shows "+ 새 패널" (the same chip as a panel's "+ 터미널") and the trash button side by side where its count is; the trash button no longer covers the count. They appear 0.35 s into a hover (with reduced motion too) so a quick click or long press still selects or moves the project, and a long press on the chip moves the project too. The "새 패널" row at the end of each project appears only while a terminal is dragged.
- Chat composer in affectUI's style (its free Text Area, Icon Button and Button: a 14px card, a text box that grows with the text, a bar of 32px buttons) with files: paste or drop images, or press +; images show as thumbnails above the text, other files as name and size, x takes one out. On send each file is saved under the app's data (kept a week, 20 MB and 10 files at most) and its path goes into the message, which Claude and Codex open. The phone page keeps its own composer.
- Chat: rows Claude Code logs from the raw API request (system reminders, other sessions' messages) are no longer shown as your messages; the chat reads the last 8 MB of a conversation (was 2 MB), so earlier requests, including ones typed in the terminal, stay visible; cancelling a waiting message puts it back in the composer; a message no longer waits on "checking the terminal" for a panel refresh under 5 s old.

## 2.7.1 - 2026-11-30

- The phone no longer gets stuck on "Whitebox on the computer is not ready" (and `whitebox` commands on "Panel membership is stale") after one panel refresh in the window never finished: a refresh stuck for 15 s is replaced by a new one, a new terminal's mount no longer holds it, and the stale message says which step it was stuck on.
- Lighter with many terminals: an AI's session log is read in 1 MB slices and at most three at a time (a first read held up to ~100 MB per log at once, for every AI terminal together); panels not on view refresh their screens every 4 s and their task titles every 10 s instead of every second.
- A new terminal may take up to 90 s to join its panel before its AI is not started (a busy app could miss the 30 s limit, so `whitebox new-terminal` and the phone's [+ New session] opened a shell with no AI).
- When the panel roster is stale, `whitebox` commands now say how old it is, which operation holds the queue and the step times of the last slow refresh.
- Codex: a turn that ended on an error (usage limit, stream failure) is no longer shown as working until the next request; plan approval ("Implement this plan?") and MCP tool approvals count as waiting for you (phone "needs you" notifications); `npx @openai/codex` is followed to the process that writes the log; a subagent's extra log no longer unbinds the chat.
- Codex chat: injected AGENTS.md / environment context, interrupt and `!` shell notes are no longer shown as your messages; code-mode tool rows show the command or files instead of raw JavaScript; more footer rows are recognised as an empty input box.

## 2.7.0 - 2026-11-27

- Phone notifications: tap [Notify me] on the phone page and the phone is told when an AI finishes the work you gave it or stops to wait for your answer, even with the page closed. Tapping a notification opens that chat. A chat open on the phone is not notified. Notifications go through the browser's push service (Google's for Chrome on Android) encrypted for that phone; it can see when one is sent but not what it says. Settings › Remote lists the phones that get notifications and turns each off.
- The bar above a terminal that showed "Waiting for peer reply" with the whole request one AI gave another is gone; only a lost collaboration link is still reported there.

## 2.6.0 - 2026-11-27

- The phone page can start a session: each panel has [+ New session]; pick Claude or Codex and a new terminal opens in that panel's folder (it also appears on the computer) and its chat opens at once, showing "Starting…" until the AI is ready. A panel without Claude or Codex yet is still listed so you can start one there.
- A running AI whose conversation log is not found yet (a fresh session, an idle Codex) can still be written to from the phone instead of the page turning read-only.

## 2.5.0 - 2026-11-26

- The chat view reads like a messenger: it uses the pane's whole width, your messages are bubbles on the right and each AI answer (with its work rows) is one bubble on the left under the AI's name. The phone page looks the same.
- A message typed while the AI works goes in at once, and Claude or Codex takes it at its next gap, as when you type in the terminal; it no longer waits for the whole task to finish. Messages Claude took in mid-task appear in the conversation where Claude read them.
- [Stop and send] (or Ctrl/⌘+Enter) stops the current work with one Esc and sends the message right away. A message still waiting (for example while the terminal is being checked) has the same button.
- Typing "/" lists the AI's commands and skills: Claude's built-in commands, your and the project's commands and skills, and enabled plugins (from the Claude folder that AI runs with, so claude-ubion shows its own); Codex's built-in commands, custom prompts (/prompts:name) and skills ($name). Arrows move, Tab or Enter picks, Esc closes. The phone has the same list.
- Codex terminals on macOS show their conversation in the chat view and on the phone again instead of "This terminal's conversation log was not found yet". A helper process Codex starts shortly after launch (codex-code-mode-host) was taken for Codex itself, so its conversation file was never found; Codex's working and idle state is also read from that file again.

## 2.4.0 - 2026-11-26

- The phone page can be installed as an app. With HTTPS Certificates turned on in your tailnet's DNS settings, Whitebox gets a certificate for this computer's Tailscale name and serves the page at https://<name>.ts.net:7790; Chrome then offers [Install app] (Android adds it to the app list, iPhone uses Share › Add to Home Screen). The old http address redirects to the new one.
- Without HTTPS the page works on http as before, and Settings › Remote explains how to turn HTTPS on (with a link to the Tailscale DNS settings). Turning it on puts this computer's Tailscale name in the public certificate logs.
- The installed app opens at once even when the computer cannot be reached, then shows "Cannot reach the computer" and keeps retrying. Only the page frame is kept on the phone; conversations are never stored there.
- The left sidebar draws tree lines: a grey line from each project to its panels and a line in the panel's colour from each panel to its terminals, replacing the panel colour bar.

## 2.3.0 - 2026-11-26

- The phone page now shows conversations, not terminals. Tapping a Claude terminal opens its Claude conversation and a Codex terminal its Codex conversation, drawn exactly like the desktop chat panes (your request on the right, the answer as text, tool work folded into one row). It loads at once: the 1.15 MB terminal engine is no longer sent to the phone, and pages and conversations are gzipped.
- Only Claude and Codex terminals are listed; shells, Gemini and Grok are hidden on the phone.
- Messages from the phone go through the same safe send as the desktop chat: they wait while the AI works or has a question open, and are never sent twice.
- When the AI asks something (for example permission to run a command), the phone shows the question as it appears on screen with 1, 2, 3, Enter and Esc buttons to answer. A Stop button (with a confirmation) ends the current work. If the AI exits, the earlier conversation stays readable and the input is locked.
- Opening the phone page no longer shrinks the terminal on the computer to phone width.

## 2.2.0 - 2026-11-25

- Open Whitebox on your phone in the browser: Settings › Remote turns on a phone page served only on this computer's Tailscale address (port 7790). It lists every panel's terminals with their state and opens one live, with a key row (Esc, Tab, Ctrl, arrows, ^C, Enter) and a compose box that sends text, Korean included, in one go. Works on iPhone and Android with no app to install; add it to the home screen to use it like an app.
- Only a device signed in to the same Tailscale account as this computer can open it (checked with `tailscale whois` on every request; a failed check refuses). The page also checks its host name, origin and a per-launch token, so another web site cannot reach your terminals. It is off until you turn it on.
- Settings › Remote shows the address with a QR code to open it on the phone, the Tailscale state, the phones connected now, and the SSH way (`whitebox phone`) as an advanced option.

## 2.1.1 - 2026-11-25

- A project's panels sit one level inside the project in the sidebar, so it is clear which project they belong to.
- Closing a terminal of a group with X takes it out of the group: opening the group again no longer brings it back, also for a named group of two.
- Sizes you dragged in a split stay when a terminal joins or leaves it: a new terminal halves only the terminal it opens beside, and a removed one leaves its space to its neighbour. A split you never resized still shares the space evenly.
- New terminals and the trash are fast again in a long-used workspace. With many archived terminals the saved state reaches megabytes and was written several times per click (about a second per new terminal or trash); it is now written once after the action, and the trash list is built only while the trash is open.
- A question in the popup at the bottom right is shown once, in its answer field, instead of also above it.
- The Dock icon keeps its running dot: showing a popup no longer hides it for a moment (macOS), which made the dot disappear when you switched to another app.
- An AI in a panel is told, on its next turn, when a terminal moves into or out of its panel, or when its own terminal moves to another panel, with the panel's current terminals.

## 2.1.0 - 2026-11-25

- Phone access works like herdr: straight over SSH, with no server or account in between (use Tailscale or another VPN away from home). `whitebox phone` lists the terminals of every panel; picking one now opens the real terminal live instead of a text screen refreshed every second. You see the current screen at once, then its output as it happens, with colors and cursor, and every key goes straight in (arrows, Esc, Tab, Ctrl keys from your SSH app's key bar). `Ctrl+\` goes back to the list. It works the same from a Windows PC with the OpenSSH server.
- As in herdr, the terminal's size follows whoever used it last. Opening it on the phone, typing there or rotating the phone makes it the phone's size, and the Mac pane shows "In use on a phone". Clicking, typing or pasting in that pane, or resizing it, takes it back to the pane's size, and when the phone leaves, the pane's size returns.
- `whitebox connect` (JSON-RPC 2.0 over SSH, like `hc connect`) adds `terminal.attach`, `terminal.input`, `terminal.resize`, `terminal.focus` and `terminal.detach`, with `terminal.output` and `terminal.closed` notifications. An attach with `observe: true` watches without ever typing or resizing, for a phone app.

## 2.0.45 - 2026-11-25

- Use Whitebox from your phone over SSH. Turn on Remote Login on the Mac, connect with any phone SSH app and run `~/.whitebox/bin/whitebox phone`: it lists the terminals of every panel with their state (working, waiting for an answer, idle), opens one to show its screen fitted to the phone width, and types what you send into it like the keyboard (an empty line presses Enter; `:esc`, `:c` for Ctrl+C, `:1` or `:y` press a single key, `:b` goes back). Nothing listens on the network: the connection is your own SSH login, and the command refuses to run inside a Whitebox terminal.
- `whitebox connect` carries the same calls as JSON-RPC 2.0 lines on stdin/stdout (`ssh mac ~/.whitebox/bin/whitebox connect`): `hello`, `terminal.list`, `terminal.read`, `terminal.send` and `terminal.key`, for a phone app to build on.
- Switching a terminal to chat shows the latest message at the bottom, also when switching back to chat again; before, the chat opened at the top.

## 2.0.44 - 2026-11-24

- Each panel in the sidebar has its own name line: its colour (click to change it), "Panel N", how many terminals it holds, and **+ Terminal** at the end. Its terminals sit inside its colour line, and **New panel** is at the end of every open project, so it is clear which panel a new terminal joins and where a new panel goes. Clicking a panel's name line opens its selected terminal.
- A terminal added to a group's terminal joins that group instead of making a second group: **+ Terminal** on a member panel (also while one of its terminals is shown alone) and splitting the focused terminal both change the existing group.
- Dragging a border between split terminals resizes only the two terminals beside it. With three or more side by side, the others keep their size; in a 2×2 split, dragging the border under the top-left terminal moves the left column only (the split turns so that column stacks on its own), and dragging a border in the other direction does the same for its row.
- **Clean up idle sessions** under **Answers to check** counts the terminals not typed into, opened or worked by their AI for seven days, lists them and, after you confirm, moves them to the trash. The terminal on screen and terminals at work are never included.
- A failed or interrupted message between terminals no longer stays above the screen as "Delivery failed"; only deliveries in progress show there.

## 2.0.43 - 2026-11-24

- Updating from 2.0.41 no longer rolls back. The updater waits up to 30 seconds for the new version's window to report ready; on a busy machine 2.0.42 could miss that while its terminals were still attaching, so the updater restored and reopened the old version. The workspace now reports ready as soon as it is drawn and attaches terminals afterwards, no longer waits for review history or the analysis model list at startup, and a failure in chat panes, groups or the sidebar summary can no longer hold startup.
- Understand · Review is removed: the panel on the right (which opened again after every restart), its button, automatic analysis, the analysis and Jev settings and the "next request" dialog. Whitebox no longer calls an AI model to analyse terminal work. Terminal names still come from your requests, which are now recorded without any model call.

## 2.0.42 - 2026-11-24

- The sidebar is redrawn in the affectUI Tree View look: 28px rows, projects as rounded squares with their initial, and one colour bar per panel instead of a box. Each terminal shows which AI runs in it (C Claude, X Codex, >_ a shell) and its state at the end of the row; a project row sums up its terminals (working, answers to check, count). About twice as many projects and terminals fit on one screen. **Answers to check** at the top counts the terminals with a new answer and opens them one by one.
- Clicking a terminal in the sidebar shows that terminal alone; its split comes back from the group. Every split on screen is now a group, including a split inside one panel, and splits made before this version become groups once. Dropping a terminal or a whole panel on a group adds it to that group's split, placed the way **+ Terminal** adds one. A new group arrives with a short highlight and "Group created".
- The chat view follows Paseo's conversation layout (Apache-2.0, see renderer/THIRD_PARTY_NOTICES.md): your request in a bubble capped with **Show more**, the answer as plain Markdown, tool calls grouped into one row, and a finished turn's work folded into one summary line above its answer, with copy and time below it. Nested lists keep their levels, numbered lists keep their numbers, https links open in the browser, and Korean wraps between words.
- Terminals get their name from your request again while the analysis of that request is still waiting (only the selected terminal is analysed first); slash commands and resumed-session summaries never name a terminal.
- The question window in the corner is wider (400px) with larger text, the question as a heading instead of a caption on a box border, and taller options, following WCAG 2.2 SC 1.4.8 line length and spacing.

## 2.0.41 - 2026-11-23

- Chat view replaces Summary mode. **Terminal / Chat** at the top shows every Claude or Codex terminal on screen as a chat inside its own pane (the chat button in a pane header switches one pane). The bubbles come straight from that terminal's own conversation log, with tool calls folded into one line and no extra AI call; the terminal keeps running underneath with its size unchanged. A message typed in the chat goes to the same AI session and waits while the AI works, the terminal has unsent text or the AI asks a question in the terminal, which the chat points to with **Show terminal**.
- Groups: when you drag a terminal from another panel onto the screen, that mixed split becomes a group named "그룹 N" with its name open to type a better one. Later drops just change its split. Groups are listed right under the project search; click one to bring its split back, or use ⋯ to rename it or ungroup (terminals and panels stay). An unnamed group disappears when its split is back to one panel.
- Whitebox uses far less CPU while AI terminals run. Its background monitor kept at most 300 parsed transcripts, but a scan reads every recent Claude/Codex log (about 330 on a busy machine), so each scan pushed out exactly the logs the next one needed and re-read them all: 2.5-3.5 s per scan, about one full CPU core all the time. It now keeps what recent scans still read. On the same machine the monitor's steady CPU went from about 106% to 17%, and one scan from about 3 s to 10-90 ms.
- Summary mode is removed: the summarized answers, the summary model calls, the usage meters, past requests, image attachments and 2048. Understand · Review is unchanged.

## 2.0.40 - 2026-11-23

- You can now choose each panel's colour. A small swatch at the bottom right of every panel box in the sidebar opens eight palette colours and a custom colour picker; the terminal headers, the sidebar box and the top path follow the choice, and it is kept across restarts.
- Asking a Codex terminal from another terminal in the same panel (`whitebox_ask`, `whitebox send`) works again with newer Codex builds. They write the model in lower case in the status row under the input box (`gpt-6.2-sol high · ~/project`), and Whitebox read that row as an unsent draft, so every request to an idle Codex was refused with "상대가 작업 중이거나 입력 중인 글이 있습니다".

## 2.0.39 - 2026-11-23

- When terminals from different panels share one screen, each terminal header is now tinted with its panel's colour (the selected one a little stronger), and the sidebar panel boxes carry the same tint, so you can tell at a glance which panel a terminal belongs to. The top path shows the selected panel's colour and terminal name. The project name appears small on the right of a header only when terminals from more than one project are on screen.

## 2.0.38 - 2026-11-19

- Claude and Codex in a Whitebox terminal now answer in the language you write in. Whitebox's own instructions to them were English, and in long sessions with English files and logs they sometimes slipped into English after a Korean message. Each message now carries a short note naming its language (Korean, Japanese or Chinese, written in that language), or for other languages a rule to follow the words you typed rather than pasted logs or code.

## 2.0.37 - 2026-11-18

- No change to the app itself. This release carries the repository's new real-app check for claimed UI fixes (`scripts/repro-check`) and the rule that an AI's completion report links the evidence behind each claim. CI now audits the packages that ship inside the app, and the update checks are pinned to the official 2.0.36 installers.

## 2.0.36 - 2026-11-16

- A terminal dragged onto another one now lands on the side you dropped it on. Whitebox used to rearrange every view into an even grid in reading order, so a terminal dropped on the top or bottom edge appeared beside its target instead. A view you arranged yourself now keeps that arrangement when a terminal is added or closed, and after a restart; a view you never arranged stays the automatic grid.
- With several terminals on screen, each one shows next to its token count which project it is under, or “No project” when it is under none.

## 2.0.35 - 2026-11-16

- A terminal restored after Whitebox restarts no longer fills the new shell with text such as “32;56;47M” whenever the mouse moves. An AI program that was closed together with Whitebox left mouse reporting and its other screen modes switched on; Whitebox now switches them off before the new shell starts, and the “restored” notice appears on its own line below the old screen instead of being written into the middle of it.

## 2.0.34 - 2026-11-12

- A Summary request sent while the AI works now goes out on its own once the reply is finished. Claude's input box was misread as holding a draft whenever its status line had no brackets (for example “Opus 5.5 │ project”), so queued requests waited until “Send anyway”; anything below the input box's closing rule is now ignored. A finished Codex reply also ends its request right away instead of after 15 minutes: Codex closes its session log between turns, and Whitebox now keeps reading the log it saw that process write.
- Summary mode no longer shows the “Request sent · AI reply · Understanding · Review” step strip above the conversation.

## 2.0.33 - 2026-11-12

- Whitebox uses much less CPU with many AI terminals open. The background session monitor no longer re-analyzes every past conversation each scan, reuses unchanged cards, re-reads a large live transcript at most every 3 seconds, and waits at least 1.5 seconds between file-triggered scans; with six live AI sessions its CPU dropped from about 52% to 22% of a core. The tmux probe runs every 30 seconds instead of 5 when no tmux session exists, and the terminal review reuses the screen text read a moment earlier instead of reading every terminal again. Background cards may update up to 3 seconds later; terminal status and Summary mode are unaffected.
- Choosing the Summary tab opens the 2048 board right away; it still folds when the summary arrives. Its button is now “머리 식히기 · 2048” (Take a breather).

## 2.0.32 - 2026-11-12

- Summary mode reads like a chat: your request sits in a bubble on the right with its time and state below (a reply to the AI's question is tagged “Decision”), and each summary flows on the left under a “W · Whitebox summary” header that names its shape and whether Jev or the summary model chose it. Copy and “View original reply” are quiet text buttons, and the working state shows as a summary in progress.
- Each shape has its own layout. A code change lists every edit with how it is known (seen in the record, reported by the AI, inferred) and a “Still to do” box; a review ranks findings by severity; a decision shows its options as cards with the recommended one highlighted.
- A draft card shows the draft's title, length and item count, and a bar with the number of items in each section, counted from the draft itself; a saved draft says when it was saved.

## 2.0.31 - 2026-11-12

- Summaries take the shape of what you asked for: a draft, a code change, an answer, a review or a decision. A draft shows what the draft itself says, its outline and opening, with “Show the full draft”, copy and open-file buttons, and asks what to settle before sending; a review lists findings most severe first. With Jev connected, Jev picks the shape when one is clearly right, and a draft is summarized even when Jev would pass the reply through.
- `/clear` (and `/new`, `/reset`, `/resume`) clears Summary mode, whether typed in Summary or in the terminal: earlier summaries fold away behind a divider, Past requests keep every request with a “Conversation cleared here” line, and choosing an older one opens it again. `/compact` adds a divider and keeps every summary.
- A skill sent from Summary with words after it (`/grill-with-docs …`) completes normally instead of failing with “couldn't find this request's completion record” after three minutes.

## 2.0.30 - 2026-11-11

- The tray icon in the macOS menu bar is drawn at menu-bar size instead of as a large, cropped app icon.

## 2.0.29 - 2026-11-11

- Whitebox uses far less memory over long sessions. Trimmed transcript excerpts no longer keep whole transcripts alive, process scans reuse one worker instead of starting one every second, and finished collaboration jobs, token records and notifications are pruned. The terminal host saves streamed output every 20 seconds instead of every second, and a terminal moved to the trash releases its screen.
- An external `whitebox claude`/`whitebox codex` session closes when its terminal window closes, and leftover test-profile terminal hosts exit on their own.
- Summary mode shows what the AI is doing: the file it is editing, the command or search it is running, helper AIs, elapsed time, tool and file counts, compaction, retries, usage-limit waits and approvals. A reply that finished while background work still runs reads as done and you can send right away.
- Summary mode works with Codex 0.160 sessions and with Gemini and Grok terminals.
- Queued Summary requests are sent as soon as the AI is idle; they no longer stay stuck behind “Send anyway”. Long tasks are not cut off after 15 minutes while the AI is still working, a queued request says what it is waiting for, and an interrupted one can be resent.
- Attach screenshots to a Summary request by picking a file, pasting or dragging an image (#170).
- Cmd+W closes the window on macOS, including while a terminal has focus (#169).
- Korean typed quickly no longer turns into “.”, and a syllable being composed is kept when panes rearrange or the Summary composer is briefly unavailable.
- Claude starts in its dark theme because Whitebox now answers terminal color queries.
- The tray icon opens a small panel with running terminals, direct runs, recent activity and a quit confirmation.

## 2.0.28 - 2026-11-10

- The right side of Summary mode now lists Past requests: every request in this conversation, including ones typed in the terminal, newest first, each with the summary's actual answer on one line. A request sent right after the AI asked you something is tagged “Decision”, and the request in progress is highlighted. Clicking one scrolls the conversation to that request and highlights it without leaving Summary mode. The old status block is gone; progress shows in the steps at the top and the line above the input.
- The Summary header shows the model and effort of the AI's latest reply, the account usage limits, and a Token history panel for this conversation and the last seven days.
- A message sent while the AI is working joins the running turn: its answer appears under that message, and it no longer reads as a stuck “Queued” request or holds later requests for 15 minutes. A pasted message is matched by what was typed.
- A reply that asks you a question counts as finished: answering it with a different request closes it as completed instead of “interrupted”, and 2048 folds when its summary arrives.
- Options listed before a closing question such as “Shall I go ahead with all three?” are shown as the reply's choices.
- Code-change replies no longer fail to summarize for lack of a quoted code line; only written documents must appear verbatim. A summary that fails its checks records why.
- Verify official 2.0.27 installers alongside all retained Windows and macOS update cohorts.

## 2.0.27 - 2026-11-10

- Summary cards say what they are: a Whitebox summary, an AI reply shown as written (a short reply without work, shown at once with no summary call), or a failed summary that shows the reply, the reason and a “Summarize again” button. A failed summary no longer switches to the terminal or cancels queued requests.
- A finished turn that changed files, ran commands or says it is done (“완료했습니다”) is always summarized from what was actually recorded, so “done” replies tell you what was done.
- A timed-out summary is retried once automatically; a sign-in or permission problem says where to fix it instead of retrying.
- While the AI works, Summary mode shows what it is doing right now, such as “Running tests…”, “Editing files · auth.js…” or the AI's own progress line, read from its session log without any extra AI call. Command arguments are never shown.
- While a summary is being made, Summary mode shows only the status instead of the raw reply.
- A reply that ends with a choice shows the question and every option exactly as written, with the option the reply recommends. Tables render as tables, sentences break onto their own lines, and labels such as F1 or E3~E11 are explained at first use.
- Summaries arrive about three times faster: analysis runs at low effort by default. Choose low, medium, high or the terminal AI's own setting under Settings › Review.
- Summary analyses no longer hold back an app update; they run again after the restart. The update notice names what is still running when something else blocks it.
- The interface uses the bundled Pretendard font, so Korean and Latin text share one size and weight. Choose the system font or Geist under Settings › General.
- 2048 can be played while the AI works as well as while it summarizes. When the wait ends the board folds, and the game button always stays.
- Verify official 2.0.26 installers alongside all retained Windows and macOS update cohorts.

## 2.0.26 - 2026-11-09

- Summary mode shows the same answers and content as the terminal-mode review panel: answers are read from the live review results instead of saved copies, so stale or out-of-order entries and leftover “no concrete result yet” cards no longer appear. Summary keeps only your own sends.
- A custom command or skill sent with content, such as `/grill-me <question>`, is treated as a request: its reply is captured, summarized and shown as typed. Built-in controls such as `/clear`, `/compact` or `/model` stay out of review.
- The `/` command list in the Summary composer opens above the input instead of pushing it down.
- 2048 is now for the wait while a summary is generated: by default it appears only while the AI is summarizing and closes when the summary arrives. Choose “Any time” under Settings › Play 2048 to keep playing whenever; the collapse option applies to that mode.
- Never show a line the AI printed mid-turn (for example “Verified. Now updating local state…”) as a turn's answer; a waiting card shows the finished reply only.
- Follow the latest request by time in Summary mode, and show the transcript in time order, so an older unfinished turn saved later no longer keeps “Waiting for the AI reply” after the newer answer is done.
- Show the AI's actual reply on a finished turn's Summary card while its analysis is still queued, instead of “no concrete result yet”.
- A Summary request sent as a paste, or sent with “Send anyway” while the AI was working, now completes when its reply finishes instead of holding later requests in the queue for 15 minutes.
- The Summary review status shows the reviewer's live state (watching the work, preparing evidence, analyzing), matching terminal mode, instead of “Waiting”.
- Long-running background commands and background helper AIs keep their sidebar icon while they run, including commands with quotes or multiple lines.
- The terminal redraws sharply after zooming or moving the window to a display with a different pixel density.
- Read Claude sessions from every Claude config folder (for example `~/.claude-ubion` used by claude-ubion), so their completion, Summary, review, background icons and usage work, and install the attention hooks in each folder.
- Verify official 2.0.25 installers alongside all retained Windows and macOS update cohorts.

## 2.0.25 - 2026-11-09

- Keep a valid Summary brief when the model quotes the request or reply with normalized whitespace, and tell the repair pass exactly which citation to copy verbatim (typos and markdown included) instead of reporting a missing brief.
- Scope the “Could not create a summary” notice to the terminal whose summary failed; switching to another terminal no longer shows it.
- Type `/` in the Summary composer to list the AI's slash commands (built-in, custom, skills and installed plugin commands for Claude; built-in and custom prompts for Codex) with arrow-key, Tab/Enter and click selection.
- Show Claude Code monitors as an eye badge on the terminal in the left tree, beside the background-task badge, with each watch listed in the task popover until it is stopped or expires.
- Summarize a finished reply that asks you to choose or clarify instead of parking it as “no concrete result yet”; only a bare promise of future work without a question still waits for evidence.
- When a reply is too short to analyze, the Summary card shows the reply itself instead of the “no concrete result yet” placeholder.
- The sidebar trash icon now moves a terminal to the trash (stopping its session and keeping output and review records restorable) instead of terminating and removing it outright.
- “Send anyway” on a queued Summary request delivers while the AI is still working; a repainting spinner no longer sends the request back to the queue.
- Verify official 2.0.24 installers alongside all retained Windows and macOS update cohorts.

## 2.0.24 - 2026-11-09

- Never summarize provider slash commands such as `/clear`, `/compact` or custom skill commands; commands typed in Summary mode are still delivered and release the queue once the prompt returns.
- Fold the Summary mode 2048 board when the summary finishes instead of when the reply arrives.
- Share one 2048 board across every terminal and session so play continues after switching or restarting; older per-terminal boards migrate to the furthest game and best score.
- Release queued Summary messages when the AI reply has finished, including replies that end with a question and answers to such questions.
- Add a Stop control in Summary mode that interrupts the request you sent with one guarded Escape to the same AI session.
- Stop showing “Waiting for the AI reply” once the reply has finished, including replies that end by asking you a question.
- Verify official 2.0.23 installers alongside all retained Windows and macOS update cohorts.

## 2.0.23 - 2026-11-08

- Collapse the Summary mode 2048 board when an AI reply arrives by default, preserving its tiles and score and allowing it to be reopened.
- Add a saved “Keep expanded” game setting; retain the existing always-visible and summarizing-only visibility choices.
- Verify official 2.0.22 installers alongside all retained Windows and macOS update cohorts.

## 2.0.22 - 2026-11-06

- Preserve live startup terminal identity when an early PID event is followed by a stale metadata response, while keeping real stop events authoritative.
- Add “Send anyway” to queued Summary requests, delivering once to the same AI terminal without waiting for reply capture or model analysis.
- Release queued requests automatically after a completed reply even when old working indicators remain in terminal scrollback or model analysis is still running.
- Fix summary progress, historical reply ordering, archived delivery lookup, interrupted states and startup trust menus appearing as user requests.
- Open 2048 by default, add an always-visible or summarizing-only setting, and animate tile movement, merges, spawns and scores with reduced-motion support.
- Record shared GitHub rankings as deferred; keep login and ranking controls out of the app.
- Verify official 2.0.21 installers alongside every supported Windows and macOS update cohort.

## 2.0.21 - 2026-11-06

- Keep recorded tasks without an analysis ID readable during startup. Match retained review failures only when both the task and analysis IDs are present and equal, so normal saved records cannot stop renderer readiness or trigger update rollback.
- Use the same retained-analysis identity check in terminal review and Summary mode.
- Reorder sidebar projects by holding and dragging their names, with insertion guides, edge scrolling, cancellation, keyboard movement and saved ordering.
- Remove the redundant local workspace identity block above project search.
- Exercise recorded-task profile restoration during official 2.0.19/2.0.20 upgrades and candidate automatic reinstalls, alongside every supported Windows and macOS cohort.

## 2.0.20 - 2026-11-06

- Apply the approved affectUI Summary layout with keyboard-accessible mode controls, readable answer cards, real request/review status, copy/original actions, and a compact sidebar on small windows.
- Add an optional 2048 game while replies and summaries are prepared. Preserve each terminal's board and score across view changes and restarts without sending game keys to the AI.
- Deliver queued requests once the preceding reply has been recorded, without waiting indefinitely for model summaries. Match early summaries to late send acknowledgements and retain editable drafts and guarded delivery.
- Observe completion after reconnecting to an in-flight AI request, and explicitly summarize an existing reply when Summary mode is opened.
- Clear superseded review failures after a newer successful analysis. Preserve earlier articles and distinguish failed final/additional analysis from a completed prior review, with an explicit retry action.
- Verify official 2.0.19 installers in addition to all earlier supported Windows and macOS update cohorts.

## 2.0.19 - 2026-11-06

- Add a Summary mode for running AI terminals: read summarized replies and send follow-up messages to the same session without displaying the terminal. Each terminal remembers its own mode, chat history and draft.
- Queue messages while the AI is busy, with editing and cancellation before delivery. Session changes and application restarts never replay queued or uncertain deliveries.
- Answer supported approval prompts inside the chat; use the terminal for other prompts and when summary generation fails. Terminals without a running AI keep Summary mode disabled.
- Make the canvas X hide only that view. Sidebar terminal and panel entries and their running sessions remain available; the separate sidebar trash icon terminates a terminal.
- Resume workspace initialization when a real terminal host connects after the initial bounded inventory attempts, so a cold updater relaunch can finish without reloading or replacing sessions.
- Pin the official 2.0.18 installer as the current update-compatibility baseline.

## 2.0.18 - 2026-11-05

- Arrange terminals in an aligned grid: splitting, closing, separating and placing keep equal cells with matching dividers (for example 2x2, or 3 over 2). Saved layouts from earlier versions are aligned once; dragged divider sizes are kept.
- The sidebar terminal button is now an X that closes the terminal directly instead of moving it to the trash. Existing trash entries can still be restored.
- The sidebar shows a dot only for terminals that need attention: yellow for unconfirmed answers and pending questions. Green dots are gone.
- Keep background-work badges for long, quiet AI background commands such as watchers while their process is still running.
- Verify official 2.0.17 clients alongside every earlier supported updater cohort.

## 2.0.17 - 2026-11-05

- Keep terminal text sharp in small or fractional-size panes by snapping the canvas to device pixels.
- Resume automatic analysis after it is turned off and on again, and cache identical analysis responses across restarts.
- Keep terminal operations inside Whitebox: a hook in Whitebox terminals blocks tmux, external terminal apps and similar commands and points the AI to the Whitebox tools.
- Give every pane an equal share when a terminal is split, separated or removed.
- Always submit multi-line text sent with `whitebox send`, even when the CLI shows it collapsed.
- Start standalone panels in `~/whitebox-workspace` so Claude remembers folder trust after the first answer.
- Let the `whitebox` CLI find the control file in profiles migrated from LoadToAgent.
- Remove the supporting-records disclosure from analysis cards.
- Show background-work badges for Claude and Codex terminals: monitor cards now carry their native log path, and unchanged scans keep the snapshot fresh while work is quiet.
- Verify official 2.0.16 clients alongside every earlier supported updater cohort.

## 2.0.16 - 2026-11-04

- Combine self-contained analysis summaries, visible limits and source-backed next requests with single-attempt format recovery and internal-summary filtering.
- Add terminal close commands; make X close directly and improve trash restore feedback and reliability.
- Show per-terminal AI token usage and compact badges for active background jobs.
- Repair Korean input after delayed paste-menu cleanup and reduce terminal creation/deletion overhead while preserving durable storage.
- Retain previous panel dragging, clipping and update behavior; verify official 2.0.15 clients alongside every earlier supported updater cohort.

## 2.0.13 - 2026-11-03

- Fix Korean input after paste: finish preceding IME text before clipboard bytes,
  reset the native input context and shadow selection, and let Hangul jamo keys
  reach the browser IME even when macOS omits its composition flags.
- Open additional Codex/Claude panes with `whitebox new-terminal codex --count 3`
  or the panel MCP tool. Adopt each terminal before launching its provider so
  its Whitebox tools are discoverable. Failed or uncertain launches never replay.
- Restore reliable cross-panel dragging during native window blur and drops
  into terminal content, keeping panel membership and live PTYs intact.
- Compact attention dialogs to 320px with neutral light/dark surfaces and
  scrollable commands, keeping the shipped multi-question pager and answers.
- Build on the published 2.0.12 code, preserving its review, settings, process
  monitor, shell paste, completion badge, and data/layout behavior. Add official
  2.0.12 Windows and both Mac architecture installers to packaged update checks.

## 2.0.12 - 2026-11-02

- Preserve relevant implementations, actual caller operations, failures and
  numeric conditions when selecting terminal-analysis evidence. Keep source
  identity and verified original spans, and expose bounded recovery limits.
- Keep checking and explanation requests within their scope, report negative
  checks without assigning unrequested fixes, and retain conditional repair
  authorization and the latest restrictions.
- Reduce analysis retries with consistent uncertainty/action fields and less
  duplicated follow-up text while retaining citation and length validation.
- Deliver the explicit final Claude review result after provisional messages;
  preserve request identity across consecutive analyses and queued sessions.
- Generate a fresh analysis on explicit reanalysis, keep prior usable results
  after errors, and show one aligned loading indicator.

## 2.0.11 - 2026-11-02

- Connect project panels with indented tree branches while preserving panel
  boxes, colors and interactions. Fit the tree within narrow sidebars.

- Show unread completed AI answers as yellow dots and reviewed answers as green
  dots. Keep acknowledgements stable across delayed observations; new answers
  require review again and update the app icon count.
- Use Jev only to screen whether interpretation is needed. Claude/Codex produce
  the actual judgment from original records, with citation validation, separate
  usage, conservative fallback and migration of previous Jev settings.
- Stop terminal sessions and foreground programs when moving them to trash,
  freeing active-session capacity. Restore retained output and review records
  read-only without restarting programs; keep the panel visible if stop fails.
- Preserve archive scrolling and copying without sending input to stopped
  processes. Keep permanent deletion and identity checks separate.

## 2.0.10 - 2026-10-30

- Return a split workspace to a persistent single-terminal view without
  restarting any terminal or interrupting background work.
- Remove the top-bar split-orientation buttons; retain drag-and-drop placement.
- Show unread completed AI tasks on the Dock/taskbar app icon and clear each
  completion when its terminal is explicitly selected or used.
- Normalize trackpad wheel distance in scrollback, AI mouse tracking and
  alternate-screen applications to prevent subpixel events accelerating scroll.

## 2.0.9 - 2026-10-30

- Explain each task with distinct result, purpose, mechanism and verification
  fields. Use task-specific JSON examples and leave optional sections empty
  when they only repeat the decision brief.
- Preserve failure, work-in-progress state, concrete conditions and verification
  limits while reducing repeated explanations for small edits and relays.

## 2.0.8 - 2026-10-29

- Reduce terminal input and background polling costs with cached screen reads,
  bounded replay hydration and process observation/parsing outside the main loop.
- Recover an open but unresponsive terminal transport without blindly replaying
  uncertain input, and release cached screens when sessions are removed.
- Refresh unchanged panel access files with a bounded heartbeat instead of
  rewriting them on every poll; preserve exact identity and roster validation.
- Show a rotating activity indicator during AI work and a green dot only after
  a confirmed answer. Keep approval/input waiting and interruption distinct.
- Apply the approved settings design with persistent appearance, language and
  terminal controls. Make saved Jev credentials visible on demand, show a saved
  mask, select Jev after key storage, and improve settings spacing.
- Page multi-question attention popups while retaining answers and delivering
  one validated response to the original terminal and request.
- Remove the unused dashboard/graph/drawer UI, its styles and obsolete fixtures.
  Keep current workspace features, preserved terminal output and update cohorts.
- Remove the duplicate topbar settings icon and keep the automatic-analysis
  toggle usable in narrow review panels and small windows.

## 2.0.7 - 2026-10-29

- Keep Whitebox's native macOS app identity for the main window and hidden
  profile guard, preventing generic exec icons and duplicate Dock entries.
- Recognize case aliases of the same data directory during update relaunch so
  the app does not compete with its own profile lock and restore an older version.
- Recover workspace startup when a new terminal host is still preparing; report
  persistent connection failures without sending a false renderer-ready signal.
- Install only the Whitebox command on new installations while preserving
  existing data, live terminal hosts and historical update compatibility.

## 2.0.6 - 2026-10-28

- Apply the approved clean terminal workspace with anonymous, color-bordered
  panel boxes and terminal-add controls inside each box.
- Open a newly created panel as a single terminal; split only when a terminal
  is added or a user explicitly arranges terminals from different panels.
- Preserve explicit cross-panel arrangements, PTY identity, buffers and split
  ratios across navigation and reloads. Keep published analysis and Jev behavior.
- Use neutral black/gray dark surfaces and reliably fit the final terminal grid
  after resize or replay. Clear recovered connection notices without duplicating
  terminal sessions.

## 2.0.5 - 2026-10-27

- Pin panels from different projects together on one canvas while preserving
  terminal processes, project ownership, splits and the saved selection.
- Recover critical execution records and linked prior checks for decision briefs;
  preserve changed user conditions, source references and explicit missing evidence.
- Recognize Codex 429 transport backoff, preserve queued reviews with a retry
  countdown, and stop bounded retries instead of reporting a generic timeout.
- Queue reviews fairly, prioritize the selected terminal and manual requests,
  publish results immediately and reject stale results from replaced terminals.
- Remove remote replay requests from collaboration synchronization to prevent
  routine refreshes from waiting behind terminal-host operations.
- Replace irrelevant Codex coding instructions for isolated terminal analysis
  while retaining tool restrictions, source validation and bounded repair calls.
- Add optional Jev typed analysis with an OS-encrypted API key and uncertainty
  handling; arrange attention questions horizontally in a bounded popup.
- Pin official 2.0.4 installers while retaining the supported older cohorts.

## 2.0.4 - 2026-10-26

- Show a new panel and connection progress immediately while its terminal starts;
  recover connection failures without creating duplicate shell processes.
- Keep expanded panel lists open when selecting other panels. Add terminals with
  the `+` button on each panel heading and move them directly to trash from the list.
- Preserve drag placement between panels and projects with the same process and
  output buffer; remove redundant terminal numbering from navigation and tabs.
- Show terminal activity through dots: green for actual work, yellow for input or
  approval waiting. Observe process-owned Claude/Codex turn records and terminal
  screens; quiet POSIX foreground commands remain working until they end.
- Keep activity detection independent of paid automatic review, reject stale
  observations, and show no aggregate activity dot on panel headings.
- Pin official 2.0.3 update inputs while retaining official 2.0.1 and all earlier
  supported installer cohorts for packaged compatibility verification.

## 2.0.3 - 2026-10-26

- Lead terminal analyses with a concise conclusion, cited reasons, material
  uncertainty and one recommended next action. Keep actual alternatives and
  detailed work records available through disclosures.
- Apply ASD-STE100 clarity principles in the selected language and enforce
  task-dependent summary budgets of 220, 450 or 600 characters.
- Retry an invalid decision brief once, count both calls' usage, and suppress
  invalid follow-up recommendations. Preserve interruption and session identity
  checks while a replacement analysis is running.
- Increase current-request evidence to 12,000 characters, mark long-answer
  omissions, and improve analysis readability with 15px body text.
- Verify updates from the official 2.0.1 installer while retaining the pinned
  1.8.32 and earlier supported compatibility cohorts.
- Update the locked Electron runtime to 44.9.3 and patch vulnerable undici and
  fast-uri dependencies; the full dependency audit reports zero vulnerabilities.

## 2.0.1 - 2026-10-23

- Serialize Windows updater helper and bootstrap log writes so concurrent
  appends cannot overwrite required installation and relaunch records.
- Persist the helper start record before acknowledging readiness. Logging
  failures remain fatal while failure cleanup still stops the owned helper.
- Include the terminal workspace features documented below. The v2.0.0
  candidate was never published; its immutable tag is retained for audit.

## 2.0.0 - 2026-10-22 (unpublished candidate)

- Publish asynchronously ready terminal process identities so Windows review
  history remains bound to the same live shell through trash and restoration.
- Introduce a terminal-first workspace: ordinary shells, terminal tabs,
  horizontal/vertical splits, resizable panes, keyboard navigation, and layout
  restoration without restarting the underlying shell processes.
- Follow the selected terminal with understanding and semantic review. Bind
  Claude/Codex by the actual PTY process ancestry and creation identity; never
  combine conversations based on a shared working directory.
- Compare observed user requests with reported work using original evidence,
  separate multiple requests, and distinguish AI claims from verified output.
  Reviews use bounded terminal screen history, not an independent code audit.
  Unknown ownership or missing evidence remains unverified.
- Remove quizzes from the default experience. Automatic review can be disabled
  in settings and uses the corresponding CLI account's model usage.
- Add Korean, English and Simplified Chinese workspace settings, a separate
  analysis model selector, and account-wide subscription usage with timestamps.
- Preserve live terminal sessions and their understanding/review results in
  trash, including across app restarts. Verify the original host identity when
  restoring; never silently replace a missing session with a blank shell.
  Label each restore action with its AI and terminal identity.
  Separate trash from settings and shortcuts in the sidebar.
- Start automatic analysis only after a newly submitted terminal request has
  a recognized completed answer and returned input prompt; do not analyze idle
  screens, temporary output pauses, approvals, or timed intermediate progress.
- Show analysis elapsed time, stop automatic retries for unchanged failures,
  clear stale in-progress state across AI process changes, and ignore clock-only
  updates in recognized CLI status bars.
- Clarify the project → panel → terminal sidebar hierarchy and retain the
  original flat terminal canvas beside the selected terminal understanding and
  review. Keep panel creation in the sidebar and remove redundant canvas tools.
## 1.8.32 - 2026-10-20

- Hide internal .specflow, .git, and .cache work folders and their sessions from
  the sidebar, including attention, active-work, and result counts.
- Preserve ordinary project folders and .github work, with stable nested-folder
  selection, deletion, keyboard navigation, and focus during refresh.
- Verify updates from the official 1.8.31 installer while retaining the pinned
  1.8.30 and earlier compatibility cohorts.

## 1.8.31 - 2026-10-13

- Keep sidebar folder paths stable when switching projects in conversations
  connected to multiple workspaces; prevent project rows from jumping.
- Verify sidebar selection with native clicks and retain the official 1.8.28
  updater cohort while adding the published 1.8.30 installer to release checks.

## 1.8.30 - 2026-10-12

- Keep new packaged terminal hosts outside the app installation so running PTY
  commands survive automatic updates and reconnect after the app restarts.
- Allow the first private terminal runtime to finish preparing on a busy disk
  before starting the bounded host connection wait.
- Preserve active work instead of offering forced termination when an older
  terminal host or a direct in-app job cannot survive installation replacement.
- Recover verified exited POSIX terminal groups without signaling live jobs,
  and keep the terminal sidebar available when one inventory source fails.
- Stop automatic attention events and update relaunches from taking window
  focus; require explicit opt-in for attention popups.
- Keep terminal keyboard input, focus and group panels consistent with cmux.
- Verify the official 1.8.28 updater while retaining earlier pinned cohorts.

## 1.8.28 - 2026-10-08

- Keep cmux project paths tied to the exact surface or root terminal shell;
  prevent build-worker directories from becoming sidebar projects.
- Delete empty or populated AI groups directly from the control-room overview,
  with confirmation, exact member shutdown and saved-layout/filter cleanup.

## 1.8.27 - 2026-10-07

- Keep group AI startup compatible with already-running older terminal hosts;
  preserve multiline requests in a private, identity-checked startup document.
- Allow empty groups to be deleted directly and clear their saved layout and filters.
- Match managed group terminal fonts, colors, cursors and tab controls to the
  connected cmux view, with exact input focus labels and split/tab management.
- Deliver group communication instructions at AI startup and scope peer lookup
  to exact group/panel identities; discard inherited foreign terminal IDs.
- Include groups in both sidebar and AI filters and separate background
  conversation attachments from group workspace capacity.

- Organize sessions and AI terminal groups in nested sidebar folders with exact
  project, folder, and session filtering and duplicate-session suppression.
- Add opt-in cmux integration with interactive terminal panels, per-session
  status, right-click layout controls, and responsive divider dragging.
- Create and manage native tmux AI groups from the new-task dialog; removing a
  member also terminates its managed terminal session.
- Generate group questionnaires from the orchestrator's relevant completed work
  and keep permission requests from forcibly switching the active terminal.
- Restore terminal replay at its original grid size to prevent scattered Korean
  text, and use a readable 15px default with cursors limited to the active pane.
- Verify updates from the official 1.8.25 installer while retaining all earlier
  pinned frozen, recent, and legacy compatibility cohorts.

## 1.8.25 - 2026-10-06

- Preserve Windows updater evidence through brief file locks and fail explicitly if logging cannot complete.
- Keep Codex conversation summary titles in the sidebar and assigned-work cards
  instead of overwriting them with the original user message.
- Include completed module and infrastructure analysis in AI questionnaire eligibility.
- Verify the official 1.8.24 updater while retaining all recent compatibility cohorts.

## 1.8.24 - 2026-10-06

- Summarize assigned work in the project sidebar and label it at the top of
  each control-room session card.
- Keep Claude subagent work visible as running until its completion is verified.
- Explain why AI questionnaire generation failed instead of showing a generic error.
- Verify updates from the official 1.8.23 installer alongside every retained
  frozen, recent, and legacy compatibility cohort.

## 1.8.23 - 2026-10-06

- Show a labeled close button in the control room AI questionnaire.
- Organize open-book summaries into headed sections with always-visible hints.
- Update the vulnerable release-tooling cache dependency to its patched version.
- Verify the packaged updater against all frozen and legacy compatibility cohorts.

## 1.8.21 - 2026-09-16

- Refresh the terminal inventory before entering focus mode so existing PTYs
  reconnect even when the renderer has not received their latest state.
- Show the actual terminal launch error when a conversation cannot be opened.
- Keep the AI questionnaire inbox available in the project control room and
  open its questionnaires only when selected, without automatic popups.
- Improve readability of the project sidebar list.
- Verify updates from the official 1.8.20 installer while retaining every
  frozen, recent, and legacy compatibility cohort.

## 1.8.20 - 2026-09-16

- Open existing GPT/Codex conversations with `codex resume` using the same
  session ID, including valid histories originally opened in Codex Desktop.
- Reuse the connected Whitebox terminal and report active-writer conflicts
  without silently creating a fork or submitting an earlier prompt.
- Update session-opening labels and retain duplicate-open protection.
- Verify updates from the official 1.8.19 installer while retaining the 1.8.18
  installer and every existing frozen, recent, and legacy compatibility cohort.

## 1.8.19 - 2026-09-15

- Allow multiline task requests through Codex startup preparation while preserving
  the complete prompt and validation of command options and conversation identity.
- Start shared Codex conversations in the selected project directory.
- Add questionnaire preferences, an inbox, and readable open-book answer history.
- Improve project-scoped attention, Claude termination detection, and Korean IME
  input responsiveness in the embedded terminal.
- Retain local design artifacts and verify updates from the official 1.8.18
  installer alongside every retained frozen, recent, and legacy cohort.

## 1.8.18 - 2026-09-15

- Update the Electron desktop runtime to 44.3.0.
- Update CodeQL security analysis to 4.38.0.
- Verify packaged updates from the official 1.8.17 installer alongside the
  retained frozen and legacy compatibility cohorts.

## 1.8.17 - 2026-09-14

- Embed the Ghostty WASM terminal engine with local rendering, Korean input,
  scrollback, themes, and accessible text output.
- Preserve printed spaces when copying terminal selections, including wrapped
  Korean text and wide Unicode characters.
- Recover connections to compatible terminal hosts and keep Codex startup
  updates from interrupting new tasks or resumed conversations.
- Support mouse back buttons and keyboard back navigation across app views.

## 1.8.16 - 2026-09-11

- Preserve Korean IME input at the terminal cursor and reconcile native input
  events without duplicate characters or unintended deletion.
- Keep Korean preedit text and the caret aligned with terminal cells, and
  coalesce Windows Codex redraws until the input cursor is restored.
- Check provider availability before opening task controls and keep the selected
  provider consistent after checking installed CLIs again.
- Use the connected WB box icon throughout the app and desktop packages.

## 1.8.15 - 2026-09-10

- Generate comprehension quizzes in background requests while keeping the
  conversation prompt and visible terminal free of quiz instructions.
- Improve open-book summaries, answer history, and quiz readability.
- Preserve Korean IME commits during rapid terminal input.
- Use the minimal Whitebox icon throughout the app and desktop packages.

## 1.8.14 - 2026-09-09

- Open existing GPT conversations from external Codex CLI sessions in a fork,
  preserving their history while avoiding the original session's active writer.
- Reuse an existing Whitebox terminal when it already owns the conversation.
  Reconnecting a live fork restores the same terminal and conversation.
- Recognize Codex writer conflicts that occur during terminal startup and retain
  a clear failure reason across restarts, including Windows terminal output.

## 1.8.13 - 2026-09-09

- Limit update shutdown to the installation's own terminal host and its live
  connections. Keep an external development host and its tasks running; stale
  records from a previous host no longer block replacement of the current app.
- Preserve managed tmux tasks when releasing the app's terminal connections.
- Offer "Force-stop work and update" when terminal cleanup blocks installation,
  with an explicit warning about interrupted and unsaved work and cancellation
  selected by default.
- Retry the retained live terminal process and confirm shutdown before starting
  the installer. Ambiguous or orphaned process identities still block installation.
- Verify cancellation and confirmed force-update through the packaged update
  button, and exercise recovery from a termination failure with a real PTY.
- Update the build dependency js-yaml to 4.3.2 for its merge-source CPU fix.

## 1.8.12 - 2026-09-08

- Reduce dashboard refresh work by reusing normalized project paths and
  preserving unchanged sidebar, history, filter, and provider elements.
- Release obsolete streaming transcript generations and bound full-history
  caches while retaining selected conversations and reloading history on demand.
- Stop artifact searches once their existing display limit is filled, avoid
  duplicate enrichment after unchanged plugin scans, and scope file discovery
  invalidation to the provider whose history changed.
- Add repeatable performance workloads and regression coverage for cache
  freshness, history reload, plugin updates, and unchanged dashboard rendering.

## 1.8.11 - 2026-09-08

- Replace PowerShell-based Windows update signature checks with a packaged
  native WinVerifyTrust verifier, avoiding PowerShell startup and module crashes.
- Reject missing or ambiguous signature results and show a concise failure
  reason instead of exposing an encoded PowerShell command.
- Exercise signed, unsigned, and tampered files through the packaged verifier.

## 1.8.10 - 2026-09-08

- Hide escaped and damaged comprehension response packets from the visible
  answer and terminal while processing their structured data in the background.
- Open comprehension questions when providers reuse choice IDs such as a/b/c
  across questions and variants; still reject ambiguous choices within a question.

## 1.8.9 - 2026-09-08

- Keep Korean terminal composition readable during mid-line edits, output
  redraws, and input at the right edge without changing committed input bytes.
- Add configurable permission and question popups with direct responses and
  stale-request checks, and improve activity-state update latency.
- Improve PTY focus layout and carry historical terminal screen-click coverage
  forward to the current interface.
- Retain the fixed 1.8.7 installer cohort and attest the official 1.8.8 installer
  as the previous stable release for packaged update compatibility checks.

## 1.8.8 - 2026-09-08

- Remove archived and expired tasks from the sidebar immediately, including
  preview counts, while keeping active child work and resumed tasks visible.
- Hide empty program rows and automatically discovered projects with no current
  tasks. Keep saved projects selectable and past conversations in history.

## 1.8.7 - 2026-09-08

- Keep the refresh button visible when an update is available, display the last
  successful check, and check the public stable release every 15 minutes.
- Bypass the HTTP cache, reject a release older than the last observed release,
  and refresh stale installer selections before downloading or reopening them.
- Serialize checks with downloads and installation, preserve verified downloads
  on unchanged releases, and report failed refreshes without a false success time.
- Add official Windows 1.8.1 and Windows/Mac 1.8.6 to packaged compatibility tests.

## 1.8.2 - 2026-09-07

- Remove viewed requests from the home needs-review list immediately and keep
  them dismissed across restarts, while showing new requests again.

## 1.8.1 - 2026-09-07

- Open live GPT conversations in focus mode through a new terminal session
  that inherits their history, while reusing an existing fork on repeated opens.

## 1.8.0 - 2026-09-04

- Add comprehension packets to completed main-agent PTY focus views so users
  can review the work, decisions, evidence, constraints, and risks before their
  next instruction.
- Keep remediation in place with pre-generated variant questions, persisted
  node-scoped scores, accessibility support, and no additional AI calls.

## 1.7.16 - 2026-09-04

- Keep responsible-flow child and execution cards at a readable width while
  their lanes are scrolled horizontally, including long status labels.
- Stack flow lanes on narrow windows so only each lane scrolls sideways and
  the surrounding focus view no longer develops a second horizontal scrollbar.

## 1.7.15 - 2026-09-03

- Restore the right-side read-only detail drawer for child nodes and execution
  records while preserving the owning root task's mounted PTY underneath.
- Remove the standalone review queue and the empty retired feature-navigation
  region, routing completed-result review through the exact owning PTY.
- Hide program/source rows such as `Whitebox · 0 tasks` when a project has no
  sessions, while keeping the saved project itself available for selection.

## 1.7.14 - 2026-09-03

- Open a running Codex Desktop main node in its existing signed fork PTY's
  full-window focus view instead of falling back to a waiting or transcript view.
- Route completed-result confirmation to the same verified PTY and reject
  ambiguous or mismatched fork candidates without creating another writer.

## 1.7.13 - 2026-09-03

- Open new AI work, active nodes, and completed-result reviews in the exact
  owning PTY's full-window focus view.
- Remove the retired conversation drawer, right-side detail popups, child
  modals, and additional runtime controls while retaining workflow status.

## 1.7.12 - 2026-08-31

- Add a focused workspace for a responsible node that moves its existing live
  PTY into a full-window terminal with a compact view of that node's flow.
- Keep child execution nodes read-only in dismissible overlays while the PTY
  continues underneath, then restore the exact monitoring view on return.

## 1.7.11 - 2026-08-26

- Force a final xterm repaint after each drained PTY output burst so completed
  live lines cannot remain in the terminal buffer without appearing on screen.

## 1.7.10 - 2026-08-26

- Group Claude Desktop and Codex Desktop conversations under their own program
  toggles even when the core monitor supplies no source plugin identifier.
- Open PTY-capable root tasks from the project sidebar directly in their project
  workflow, while keeping transcript-only records in the read-only drawer.
- Restore accordion-style project rows, reserve reordering for the drag handle,
  and hide the retired project status tabs.

## 1.7.9 - 2026-08-25

- Preserve the user's real Xterm wheel position while a remote tmux capture is
  refreshed, deferring stale buffer replacement until smooth scrolling settles.
- Deliver review quick responses exactly once through the matching signed PTY
  or its original inbox form, without crossing into another conversation.
- Keep the review composer character count and send availability synchronized,
  and expand interaction coverage for custom answers, completed helpers, and
  coordination details.

## 1.7.8 - 2026-08-25

Includes everything prepared for 1.7.7, whose tag was created but never
published because the release pipeline rejected GitHub's draft asset URLs.

- Accept GitHub's untagged draft asset URLs during release verification so a
  verified draft can be published; public releases still require canonical
  tag URLs.

- Show the running Whitebox version directly in Settings, including compact
  windows, alongside the latest release and update controls.
- Open completed canonical Codex Desktop history from every GPT conversation
  surface in a new `codex fork` PTY that inherits the original context, while
  keeping malformed, imported, and other non-writable records read-only.
- Make project and source names select their filters independently from the
  disclosure arrows, with full tree keyboard navigation and 44-pixel targets.
- Let users hide Claude Desktop or Codex Desktop history from Settings while
  keeping both visible by default across upgrades and cold starts.
- Remove the redundant completed-result acknowledgement step, show the exact
  history transition time, and improve workflow label readability.
- Reduce idle CPU and rendering work across the app: skip unchanged control-room,
  session-grid, and settings re-renders, cache repeated file reads, hashes, and
  date formatters on the monitor's hot scan path, and coalesce resize handling.

## 1.7.6 - 2026-08-24

- Open Codex Desktop conversations in a provider-native forked PTY instead of
  attaching a second writer to the immutable original thread, while preserving
  the prior conversation context and preventing passive duplicate forks.
- Add opt-in OpenCode and Aside source integrations with explicit provenance,
  project filtering, read-only imported history, and fail-closed control
  boundaries for app-owned work.
- Refine the project studio, source filters, settings, and embedded terminal
  lifecycle so refresh, attention, and explicit user actions cannot race into
  duplicate sessions or replace the active PTY.

## 1.7.5 - 2026-08-24

- Keep the Windows installer-ready signal until both the app and bootstrap have
  authenticated it, preventing a successful update from being killed before
  the updated app can relaunch.
- Exercise the real packaged 1.7.3 updater against each new Windows installer
  before publication, including its frozen one-reopen recovery path and the
  corrected automatic relaunch handshake in the new package.
- Restore updates for published 1.6.3-1.6.14 and 1.6.16-1.6.22 Windows clients
  through an immutable LoadToAgent compatibility bridge, then verify the
  second hop to the latest Whitebox release against the live GitHub channels.

## 1.7.0 - 2026-08-13

- Rename the product to Whitebox across the desktop app, CLI, packages,
  documentation, build artifacts, and repository links.
- Replace the desktop, installer, tray, in-app, and README artwork with the
  Whitebox activity-window icon, including a simplified mark that remains
  legible beside the product name at compact UI sizes.
- Preserve existing settings, local UI state, managed tmux work, bridge
  launchers, attention hooks, installer identity, and update paths while users
  cross the product-name transition.
- Retry transient startup update checks without pinning a failure panel, while
  keeping explicit manual-check errors actionable.
- Remember completed results after they are opened so the same result stays
  reviewed across app restarts, and surface it again only when the result
  actually changes.
- Verify the visible product name and icon in the renderer, packaged Windows
  executable, portable build, and installer as part of desktop CI.
- Prepare the npm package under the available `whitebox-ai` name while keeping
  `whitebox` as the primary command and a deprecated command alias for existing
  installations.

## 1.6.22 - 2026-08-13

- Let Claude tasks start in Manual, Accept edits, Plan, Auto, or Bypass mode,
  and keep Shift+Tab mode switching inside the selected PTY without losing focus.
- Make PTY refresh restart the existing app-owned provider process, then
  rehydrate its xterm under the same terminal ID without spawning a competing
  resume connection.
- Remove the redundant keyboard-focus buttons from embedded PTY headers;
  clicking or tabbing into xterm remains the direct-input path.
- Stabilize main-agent completion notifications so a new turn that begins
  immediately after the previous turn cannot trigger a false completion alert.
- Add default-on permission and structured-question popups for supported Claude
  and Codex hooks, with automatic Codex hook activation, safe terminal-prompt
  responses, and no-decision fallback.
- Bring LoadToAgent to the responsible AI when an actionable alert arrives and
  open only its existing signed PTY, without starting a competing resume process.

## 1.6.21 - 2026-08-12

- Preconnect top-level AI terminals when a project is selected while keeping
  subagent sessions task-only and avoiding duplicate replay hydration.
- Improve Korean terminal glyph spacing and smooth scrollback movement, with
  reduced-motion support.
- Allow persistent project reordering from the sidebar by drag-and-drop or
  keyboard controls.
- Keep parent agents active while nested subagents are still running, and show
  completed project results until they are reviewed.
- Clear project completion and attention badges after their current notices are
  opened, while resurfacing the badges for new results or requests.

## 1.6.20 - 2026-08-12

- Distinguish provider activity as thinking, working, waiting for explicit
  input, and completed across Claude, Codex, Gemini, Grok, and managed runs.
- Notify only for structured input, permission requests, and meaningful root
  completions while showing the actual question text in the notification.
- Deduplicate concurrent and repeated input requests by stable request ID,
  without hiding separate terminal edit approvals or shell permissions.
- Recover recent unresolved Codex input requests after startup with bounded
  scanning, and keep transient thinking or working sessions in the live view.

## 1.6.19 - 2026-08-11

- Keep only the English, Korean, and Simplified Chinese Electron locale packs
  that LoadToAgent supports, removing unused Chromium translations from every
  desktop build.
- Exclude xterm source, typings, source maps, and duplicate ESM bundles while
  retaining the browser runtime, stylesheet, package metadata, and licenses.
- Keep the README demo in the npm package while omitting unreferenced design
  screenshots from the published tarball.
- Prune packaged node-pty files to the target operating system and CPU before
  signing, and fail the build if that native runtime is incomplete.
- Reclaim stale partial downloads and installers older than the running app
  from the managed update cache while preserving active and unknown files.
- Index parsed conversation messages and lifecycle events, stream JSONL header
  metadata in bounded chunks, and avoid repeated full-session lookups to lower
  startup work without reducing the visible history window.

## 1.6.18 - 2026-08-11

- Keep inline xterm DOM, IME composition, scrollback, and input focus stable
  across live session snapshots instead of detaching and repainting the PTY.
- Connect an expanded top-level AI terminal automatically without resending its
  prompt, while preventing stale provider histories and drawer-owned PTYs from
  being mounted into the wrong view.
- Deliver raw terminal input through bounded, ordered, idempotent batches so
  reconnects and lost acknowledgements cannot duplicate, reorder, or silently
  append uncertain keystrokes.
- Restore the active xterm caret after a host reconnect only when the user is
  still working in that PTY, without stealing focus after another interaction.
- Preserve accepted, rejected, and uncertain delivery state across the Electron
  IPC boundary and safely retry only input that was never sent to a host.

## 1.6.17 - 2026-08-10

- Restore reliable native PTY input without tree-killing a still-live legacy
  host: replacement waits for its natural idle exit, preserves split UTF-8
  frames, accepts retained ANSI replay frames, and retries dropped host
  connections with bounded backoff.
- Open newly started AI work in its live terminal immediately, then bind that
  PTY only to the provider history whose first prompt, time, and environment
  match, preventing duplicate resumes and stale-history attachment.
- Keep an unanswered newest request from displaying an assistant response
  copied from an older turn.
- Retry Grok's separate first-command delivery once with the same durable
  delivery ID, and surface an uncertain result without starting a duplicate.
- Persist a distinct creation ID before spawning fresh AI terminals so a lost
  create response reuses the same running, failed, or stopped record instead
  of launching a second PTY or repeating the first question.
- Queue one newest-detail follow-up behind an in-flight drawer read and clear
  old assistant intent whenever a later user message is still unanswered.
- Reduce terminal stalls by hydrating large xterm replays in chunks and
  coalescing high-frequency persistence while bounding slow-client output
  queues.

## 1.6.16 - 2026-08-10

- Keep inline and drawer PTYs focused on native terminal input without a
  separate message composer, and preserve terminal scrollback with the mouse
  wheel.
- Prevent Electron's placeholder `path-to-app` window across Windows and macOS
  source launches by recognizing executable paths with either path separator.
- Start brand-new AI tasks without invalid recovery arguments while retaining
  recovery behavior for existing sessions.

## 1.6.15 - 2026-08-07

- Launch the source checkout with its application path when the generated
  `loadtoagent` bridge opens the desktop UI, preventing Electron's default
  `path-to-app` window from appearing repeatedly during development.
- Update the release toolchain's YAML parser to the patched dependency version
  required by the high-severity audit gate.
- Remove the duplicate message composer from inline and drawer PTY views so
  typing, paste, Enter, and Ctrl+C go directly through the terminal cursor.

## 1.6.14 - 2026-08-06

- Move the live PTY out of the right-side task drawer: clicking an AI now
  toggles its signed, interactive PTY directly below that AI in the workflow,
  and clicking the same AI again closes it without disturbing nearby work.
- Put task context behind the work-progress view, with dedicated summary,
  lifecycle, and usage tabs that expose input, output, cache, total, and
  context-window token details without crowding the terminal.
- Ship the project-first workspace and session-flow refinements, clearer
  attention and completion notifications, IME-safe command submission, and
  stronger session, terminal-host, and update lifecycle diagnostics.
- Gate Windows desktop releases with both deterministic inline-PTY interaction
  coverage and a real node-pty-to-xterm end-to-end command round trip.

## 1.6.13 - 2026-08-06

- Rebuild and republish the verified actual-PTY conversation experience from
  the latest `main` source so the desktop installers and npm package share one
  current release version.

## 1.6.12 - 2026-08-06

- Open every main task's Conversation tab as an actual connected PTY: reuse
  its exact xterm and scrollback when available, or resume the same provider
  session into a prompt-free app-owned PTY instead of rendering a terminal-
  styled transcript.
- Keep PTYs isolated across task switches, replace stopped or exited PTYs
  exactly once, and serialize resume-identity changes without duplicating AI
  processes or replaying prompts. Externally discovered tmux panes remain
  display-only for task matching instead of becoming writable by inference.
- Disable conversation input in the same event tick as a disconnect while
  preserving the focused draft, caret, and form, and retain explicit retryable
  terminal errors instead of silently falling back to a non-interactive view.
- Make automatic updates wait for confirmed direct-run, PTY, terminal-host,
  and old-app process-tree shutdown; fail closed when a managed tmux runtime
  or update-helper cancellation cannot be verified before installer handoff
  and verified relaunch.
- Prevent slow recovery or reconnect races from launching duplicate terminal
  hosts, preserve PTY output ordering across replay hydration, and keep the
  single-host OS lock until every shutdown transition is acknowledged.
- Pin manually selected tmux terminals to their exact pane even when another
  client changes panes, wait for delayed Windows ConPTY PIDs before tree
  shutdown, and refuse legacy-host replacement until the old process is
  confirmed gone.
- Give Linux and macOS terminal hosts full-identity, OS-owned locks so crashes,
  stale files, ports, and unrelated workspaces cannot false-lock one another.

## 1.6.11 - 2026-08-05

- Restore every task's Conversation tab as a terminal-shaped surface: exact
  PTYs reuse the same xterm and scrollback, while external and ended tasks use
  a safe terminal-styled transcript instead of a false empty-PTY screen.
- Keep exact PTYs attached across waiting and paused transitions, recover
  safely across PTY creation, expiry, concurrent attachment, and connection
  failures without losing a focused draft, and remove the redundant Terminal
  tab.
- Gate desktop and release builds with focused Electron coverage for terminal
  conversation rendering, PTY lifecycle transitions, fallback behavior, and
  input continuity.

## 1.6.10 - 2026-08-05

- Keep every task drawer on structured conversation by default, exposing an
  exact attachable PTY in a dedicated Terminal tab while preserving consistent
  conversation views across live, waiting, completed, failed, cancelled, and
  external sessions.
- Stabilize terminal-to-task matching across bridge and session-list arrival
  races, prevent stale list responses from erasing newer PTY state, and return
  restarted Codex subagents to active progress instead of completed history.
- Let source and npm launches detect the installed desktop app and its actual
  version, then hand verified installers to automatic quit-install-restart
  while warning about active work, detaching managed terminals, stopping direct
  runs, and blocking new work during shutdown.
- Authenticate per-update helper readiness, clean up failed helper processes
  and files, recover terminal and runner state after failures, block unsafe
  updates when the installed version is unknown, and clarify manual and
  portable update paths.

## 1.6.9 - 2026-08-04

- Replace the inline AI command box in the task map with a responsive live-
  progress overview showing the current step, recorded-step completion, active
  and finished helpers or commands, blockers, and recent activity.
- Open attachable live sessions with their PTY and restored scrollback directly
  in the session drawer, with connection, reconnect, focus, and delivery
  feedback while retaining conversation-only views for external sessions.
- Improve long-running session inspection by showing recent conversation
  immediately, paging older turns, preserving delivered messages and helper-AI
  results, and recovering linked sessions outside the recent-history scan.

## 1.6.8 - 2026-08-04

- Rebuild the light and dark palettes so terminal, tmux, drawers, graphs,
  settings, runtime states, and mobile controls consistently follow the active
  appearance without opposite-theme surfaces leaking through.
- Standardize selection and semantic status colors, raise small-text contrast,
  and add interaction-state theme auditing for hidden loading, error, history,
  permission, update, and mobile states.

## 1.6.7 - 2026-08-04

- Match result-review cards, status controls, and embedded AI command panels to
  the active light or dark theme instead of retaining dark-only surfaces.
- Improve empty-state and action contrast, and expand automated theme coverage
  across management summaries in both appearances.

## 1.6.6 - 2026-08-03

- Keep past-session details aligned with the latest observed idle state so an
  already finished task is not shown as running when its history is opened.

## 1.6.5 - 2026-08-01

- Make terminal questions delivery-safe across Claude, Codex, Gemini, and Grok
  by tracking delivery identifiers, suppressing duplicates, and distinguishing
  accepted, rejected, and uncertain sends instead of reporting false failures.
- Reattach managed tmux sessions without starting a second provider process,
  preserve pending drafts for safe retries, and keep delivery records durable
  across app restarts on macOS, Windows, and WSL.
- Preserve keyboard focus and scroll position through live session refreshes,
  and refine project navigation, settings, modals, responsive layouts, and
  light-theme contrast with a final shared polish layer.

## 1.6.4 - 2026-07-31

- Publish the verified project-first workspace with task status shown directly
  in the selected project's main view, including processing, past, and waiting
  sessions without an extra reveal action.
- Keep per-session token usage and provider usage details visible as gauge bars
  while retaining the existing desktop workflows and updater hardening.

## 1.6.3 - 2026-07-31

- Make Windows updates wait for an authenticated renderer-ready signal from the
  newly installed app instead of treating a briefly living process as success.
- Restore and focus the relaunched window, and retry startup up to three times
  when the renderer or window does not become ready.

## 1.6.2 - 2026-07-31

- Match execution details, helper-AI summaries, quick navigation, keyboard
  shortcuts, and update indicators to the light theme instead of retaining
  dark-only surfaces and low-contrast text.
- Remove the fixed login-account explanation from project history so only
  information related to the selected project's real sessions is shown.
- Replace placeholder project glyphs with clear initials and keep control-flow
  cards and long workspace paths readable in narrow project panes.

## 1.6.1 - 2026-07-31

- Fix Windows updates that could close the app without reopening it by finding
  the newly installed executable, verifying its version, and retrying launch.
- Move keyboard shortcuts into a compact brand action, remove the redundant
  help/status card, and simplify the new AI task button to one line.

## 1.6.0 - 2026-07-31

- Rebuild the home screen around project selection: keep every project visible,
  sort projects by attention and live state, and show only the selected
  project's current work and related history in the main area.
- Present AI account gauges as percentages used, keep the configured AI list
  fixed, and place the single desktop Settings entry directly above that list.
- Separate project creation from new AI work, lock new work to the currently
  selected project, and make project removal stable without horizontal sidebar
  overflow.
- Surface native Codex file-edit approval prompts in the project view and send
  proceed, remember, or reject choices back to the exact terminal or tmux pane.
- Simplify review and session cards, preserve actionable results and prior
  project history, and expand project-first visual and interaction coverage.

## 1.5.3 - 2026-07-31

- Rebuild the project-first studio shell so project context, work states,
  history, and advanced tools remain clear from 320px mobile layouts through
  wide desktop screens without overlapping or wasting tool-view space.
- Normalize button, card, modal, drawer, and settings spacing with consistent
  touch targets, readable wrapping, keyboard focus, and improved light-theme
  action contrast.
- Keep the terminal question composer, history, controls, and console inside
  the viewport at compact widths while preserving focus, drafts, and explicit
  computer-versus-AI input modes.
- Clarify review, runtime, remote-computer, update, and projectless-history
  states, including continuous transitions after a user answers a waiting AI.
- Expand interaction coverage to exercise every required visible control and
  add responsive, theme, readability, scrolling, and visual regression checks
  for the updated layouts.

## 1.5.2 - 2026-07-30

- Improve light-mode contrast across every primary view, including status
  labels, settings, review cards, runtime guidance, and terminal controls.
- Restyle the **New AI task** action so its title and `Ctrl+N` shortcut remain
  crisp on one consistent button background at wide and compact widths.
- Move getting-started help, keyboard shortcuts, connection status, and screen
  appearance controls into Settings and simplify the global header.
- Add clearer project filtering for work history, align project actions and
  labels, and normalize button spacing across responsive layouts.
- Expand automated theme, text-contrast, and overflow coverage for
  desktop, wide, drawer, modal, terminal, and mobile states.

## 1.5.0 - 2026-07-28

- Reframe the dashboard around a five-stage causal spine from intent and
  delegation through action, evidence, and judgment.
- Add a dedicated memory experience that preserves completed work as causal
  records while separating pending judgment from retained decisions.
- Unify desktop and mobile navigation, typography, themes, responsive layouts,
  and interaction language without removing terminal, tmux, automation, or
  session-management capabilities.
- Expand philosophical, readability, responsive, scroll-retention, and
  full-interaction coverage, including deterministic Electron fixture cleanup.

## 1.4.2 - 2026-07-28

- Stop stale Claude subagent launch records from keeping finished dashboard
  sessions and helper agents in the active "working" state.
- Preserve interrupted collaboration history as unverified records while
  excluding it from current-running counts.

## 1.4.1 - 2026-07-28

- Simplify conversation intervention into a focused chat composer with clear
  input and action regions, readable Send and Stop controls, and slash-command
  suggestions.
- Disable conversation and terminal Send actions for empty or whitespace-only
  drafts while preserving Enter, Shift+Enter, composition, and command routing
  behavior.
- Improve long-request reading, session-reset wording, mobile action spacing,
  status indicators, and contrast across dashboard, terminal, tmux, and
  conversation surfaces.
- Expand interaction, readability, responsive, visual, and scroll-retention
  coverage for every user-reachable required control.

## 1.4.0 - 2026-07-27

- Keep each Claude or Codex conversation on its existing external session
  until the user explicitly confirms **Reset session**.
- Send native and registered CLI commands such as `/model`, `/command`, and
  `!command` without turning them into conversation prompts or closing the
  current conversation.
- Collapse user prompts longer than 200 characters with persistent full/close
  controls, grapheme-safe previews, and a copy action for the full request.
- Add an in-conversation stop control that sends Ctrl+C to the exact terminal
  or tmux pane handling the current AI response while keeping the session open.
- Replace the home attention block with provider-reported usage windows and
  show live context size in the conversation panel.
- Add an accessible reset confirmation dialog, compact mobile conversation
  chrome, a full-screen long-request reader, and explicit 44px interaction
  targets throughout the updated UI.
- Prevent stale session-detail responses from overwriting newer terminal
  conversation snapshots.

## 1.3.18 - 2026-07-27

- Render every conversation turn as a flat transcript without message
  bubbles in both overlay and split-panel presentations.
- Keep the conversation panel in overlay mode below 1680px and reserve at
  least 960px for the dashboard in split-panel mode.
- Separate blocking responses, optional follow-ups, and run risks throughout
  attention detection and the review inbox.
- Show the exact request sentence that triggered a review item and keep
  optional follow-ups out of urgent intervention counts.
- Improve terminal command delivery, session parsing, execution summaries,
  attention highlighting, and interaction coverage.

## 1.3.16 - 2026-07-27

- Restore internal unsigned macOS updates while retaining trusted GitHub
  release URL and SHA-256 digest verification.
- Remove quarantine attributes only from the staged internal macOS app before
  relaunch.

## 1.3.14 - 2026-07-27

- Adopt the MIT License.
- Upgrade the Electron and desktop build toolchain.
- Enable renderer sandboxing and monitored worker recovery.
- Require update SHA-256 digests and platform signature verification.
- Add bounded local-data retention and restrictive POSIX storage permissions.
- Coalesce renderer work, deduplicate bootstrap calls, and define CSS cascade
  layers.
- Strengthen CI, dependency automation, signed release verification, and
  security documentation.
