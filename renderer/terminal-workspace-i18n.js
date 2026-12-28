'use strict';

(() => {
  // Only static application copy passes through these helpers. Interpolated
  // terminal output, paths, user labels and AI text are never translated here.
  const messages = [
  ["원격", "Remote", "远程"],
  ["휴대폰에서 이 컴퓨터의 Claude·Codex 대화를 봅니다.", "See this computer's Claude and Codex conversations on your phone.", "在手机上查看这台电脑的 Claude 和 Codex 对话。"],
  ["휴대폰에서 열기", "Open on phone", "在手机上打开"],
  ["꺼져 있어요. 켜면 같은 Tailscale 계정의 휴대폰에서 이 컴퓨터의 Claude·Codex 대화를 보고 보낼 수 있어요.", "Off. Turn it on to read and reply to this computer's Claude and Codex conversations from a phone signed in to the same Tailscale account.", "已关闭。开启后，登录同一 Tailscale 账号的手机可以查看并回复这台电脑的 Claude 和 Codex 对话。"],
  ["켜는 중…", "Turning on…", "正在开启…"],
  ["켜져 있어요. 휴대폰에서 아래 주소를 여세요.", "On. Open the address below on your phone.", "已开启。在手机上打开下面的地址。"],
  ["Tailscale이 설치되어 있지 않아요. 이 컴퓨터와 휴대폰에 Tailscale을 설치하고 같은 계정으로 로그인하세요.", "Tailscale is not installed. Install Tailscale on this computer and your phone and sign in to the same account.", "未安装 Tailscale。请在这台电脑和手机上安装 Tailscale 并登录同一账号。"],
  ["Tailscale이 꺼져 있거나 로그인되어 있지 않아요. Tailscale을 켜고 로그인하세요.", "Tailscale is off or signed out. Turn Tailscale on and sign in.", "Tailscale 未运行或未登录。请开启 Tailscale 并登录。"],
  ["7790~7799 포트를 다른 프로그램이 모두 쓰고 있어 켜지 못했어요.", "Could not turn on: other programs use ports 7790–7799.", "无法开启：端口 7790–7799 都被其他程序占用。"],
  ["휴대폰 페이지를 켜지 못했어요.", "Could not turn on the phone page.", "无法开启手机页面。"],
  ["이 Whitebox에서는 휴대폰 페이지를 쓸 수 없어요.", "The phone page is not available in this Whitebox.", "此 Whitebox 无法使用手机页面。"],
  ["휴대폰 카메라로 찍으면 주소가 열려요", "Scan with the phone camera to open the address", "用手机相机扫描即可打开地址"],
  ["휴대폰 주소", "Phone address", "手机地址"],
  ["Tailscale 내려받기", "Download Tailscale", "下载 Tailscale"],
  ["휴대폰 카메라로 QR을 찍거나 주소를 여세요.", "Scan the QR code with the phone camera or open the address.", "用手机相机扫描二维码或打开地址。"],
  ["휴대폰 카메라로 QR을 찍거나 주소를 연 뒤 [앱으로 설치]를 누르면 앱처럼 쓸 수 있어요. 아이폰은 공유 › 홈 화면에 추가.", "Scan the QR code or open the address on the phone, then tap [Install app] to use it as an app. On iPhone: Share › Add to Home Screen.", "用手机扫描二维码或打开地址后点按“安装应用”，即可像应用一样使用。iPhone：共享 › 添加到主屏幕。"],
  ["Tailscale의 MagicDNS가 꺼져 있어 앱으로 설치할 수 없어요. Tailscale 관리 화면의 DNS에서 MagicDNS와 HTTPS Certificates를 켜세요.", "Tailscale MagicDNS is off, so the page cannot be installed as an app. Turn on MagicDNS and HTTPS Certificates under DNS in the Tailscale admin console.", "Tailscale 的 MagicDNS 已关闭，无法安装为应用。请在 Tailscale 管理控制台的 DNS 中开启 MagicDNS 和 HTTPS Certificates。"],
  ["앱으로 설치하려면 Tailscale 관리 화면의 DNS에서 HTTPS Certificates를 켜세요. 켜면 이 컴퓨터의 Tailscale 이름이 인증서 공개 기록에 남아요.", "To install it as an app, turn on HTTPS Certificates under DNS in the Tailscale admin console. This computer's Tailscale name then appears in the public certificate logs.", "要安装为应用，请在 Tailscale 管理控制台的 DNS 中开启 HTTPS Certificates。开启后，这台电脑的 Tailscale 名称会出现在公开的证书记录中。"],
  ["HTTPS 인증서를 받는 중이에요. 처음에는 1분쯤 걸려요.", "Getting an HTTPS certificate. The first time takes about a minute.", "正在获取 HTTPS 证书，首次大约需要一分钟。"],
  ["HTTPS 인증서를 받지 못했어요. 10분 뒤 다시 시도해요.", "Could not get an HTTPS certificate. Trying again in 10 minutes.", "未能获取 HTTPS 证书，将在 10 分钟后重试。"],
  ["Tailscale DNS 설정 열기", "Open Tailscale DNS settings", "打开 Tailscale DNS 设置"],
  ["연결된 휴대폰", "Connected phones", "已连接的手机"],
  ["보는 중", "viewing", "正在查看"],
  ["파일·이미지 첨부", "Attach files or images", "附加文件或图片"],
  ["AI에게 보낼 메시지 · / 명령·스킬", "Message to the AI · / commands and skills", "发送给 AI 的消息 · / 命令和技能"],
  ["명령·스킬", "Commands and skills", "命令和技能"],
  ["이미지는 끌어 놓거나 붙여 넣어도 돼요", "Drop or paste images too", "也可以拖放或粘贴图片"],
  ["모델", "Model", "模型"],
  ["더 높음", "Extra high", "更高"],
  ["최대", "Max", "最高"],
  ["여기서는 코드 모드를 쓸 수 없어서 보통 방식으로 보냈어요.", "Code mode is not available here, so the message was sent the usual way.", "此处无法使用代码模式，已按普通方式发送。"],
  ["코드 모드는 다음에 Claude를 켤 때부터 적용돼요. 이번에는 보통 방식으로 보냈어요.", "Code mode starts the next time Claude opens. This message was sent the usual way.", "代码模式将在下次启动 Claude 时生效。本次已按普通方式发送。"],
  ["추론 {value}", "{value} effort", "推理：{value}"],
  ["표준", "Standard", "标准"],
  ["속도", "Speed", "速度"],
  ["켜짐", "On", "已开启"],
  ["꺼짐", "Off", "已关闭"],
  ["{n}배 빠름", "{n}x faster", "快 {n} 倍"],
  ["{model}로 실행돼요", "runs on {model}", "使用 {model} 运行"],
  ["추가 요금이 들어요", "billed as extra usage", "额外收费"],
  ["사용량이 더 들어요", "uses more of your limit", "消耗更多用量"],
  ["이전 모델", "Earlier models", "早期模型"],
  ["여러 에이전트로 나눠서 끝까지 처리해요\n사용량이 많이 들어요", "Splits the work across many agents\nUses a lot of your limit", "分给多个代理并处理到底\n用量消耗较大"],
  ["작업을 나눠 동시에 처리해요\n사용량이 많이 들어요", "Splits the work and runs it in parallel\nUses a lot of your limit", "拆分任务并行处理\n用量消耗较大"],
  ["오래 걸리는 작업을 계속해요", "Keeps going on long work", "持续处理耗时较长的任务"],
  ["Fast는 {model}로 실행되고, 요금제와 별도로 추가 사용량 요금이 들어요.", "Fast runs on {model} and is billed as extra usage, separate from your plan.", "Fast 使用 {model} 运行，并在套餐之外按额外用量收费。"],
  ["Fast는 요금제와 별도로 추가 사용량 요금이 들어요.", "Fast is billed as extra usage, separate from your plan.", "Fast 会在套餐之外按额外用量收费。"],
  ["코드 모드", "Code mode", "代码模式"],
  ["실험 기능", "Experimental", "实验功能"],
  ["코드를 써서 여러 작업을 한 번에 처리해요", "Writes code to do several steps at once", "通过编写代码一次处理多项操作"],
  ["기본", "Default", "默认"],
  ["기본 모델", "Default model", "默认模型"],
  ["모델 목록을 불러오는 중…", "Loading models…", "正在加载模型…"],
  ["모델 목록을 불러오지 못했어요.", "Could not load the models.", "无法加载模型列表。"],
  ["이 대화에만 적용돼요. 바꾸면 새 모델이 지금까지의 대화를 다시 읽어요.", "Only for this chat. The new model reads the conversation so far again.", "仅应用于此对话。更换后，新模型会重新读取之前的对话。"],
  ["모델 바꾸기 · 지금 {model}", "Change model · now {model}", "更换模型 · 当前 {model}"],
  ["작업이 끝나면 바꿀 수 있어요", "You can change this when the work is done", "工作结束后可以更改"],
  ["질문에 답하고 나면 바꿀 수 있어요", "You can change this after answering the question", "回答问题后可以更改"],
  ["메시지를 보내고 나면 바꿀 수 있어요", "You can change this once the message is sent", "消息发送后可以更改"],
  ["바꾸는 중이에요", "Changing…", "正在更改"],
  ["설정을 바꾸지 못해서 아직 보내지 않았어요", "Not sent yet: the setting could not be changed", "设置未能更改，消息尚未发送"],
  ["그래도 보내기", "Send anyway", "仍然发送"],
  ["설정을 바꾸고 나서 보낼게요", "Sends after the setting has changed", "更改设置后发送"],
  ["터미널 입력창에 쓰던 글이 있어서 바꾸지 않았어요. 그 글을 보내거나 지운 뒤 다시 골라 주세요.", "Not changed: there is unsent text in the terminal's input box. Send or clear it, then choose again.", "未更改：终端输入框中有未发送的文字。请发送或清除后重新选择。"],
  ["터미널 화면을 읽지 못해서 바꾸지 않았어요. 잠시 뒤 다시 골라 주세요.", "Not changed: the terminal screen could not be read. Please choose again in a moment.", "未更改：无法读取终端画面。请稍后重新选择。"],
  ["AI가 다시 시작돼서 바꾸지 않았어요. 다시 골라 주세요.", "Not changed: the AI was restarted. Please choose again.", "未更改：AI 已重新启动。请重新选择。"],
  ["지금은 AI가 바빠서 바꾸지 않았어요. 잠시 뒤 다시 골라 주세요.", "Not changed: the AI is busy right now. Please choose again in a moment.", "未更改：AI 正忙。请稍后重新选择。"],
  ["이 AI에서는 여기서 바꿀 수 없어요.", "This AI does not let it be changed here.", "此 AI 不支持在此更改。"],
  ["AI가 바꾸지 않았어요.", "The AI did not change it.", "AI 未更改。"],
  ["바뀌었는지 확인하지 못했어요. 터미널에서 확인해 주세요.", "Could not confirm the change. Please check the terminal.", "无法确认是否已更改，请在终端中查看。"],
  ["터미널에 설정 메뉴가 열려 있어요. 터미널에서 닫아 주세요.", "A settings menu is still open in the terminal. Please close it there.", "终端中仍打开着设置菜单，请在终端中关闭。"],
  ["바꾸지 못했어요. 다시 골라 주세요.", "Could not change it. Please choose again.", "未能更改，请重新选择。"],
  ["Fast 켜기", "Turn on Fast", "开启 Fast"],
  ["{model}로 바뀌고, 요금제와 별도로 추가 요금이 들어요.", "Switches to {model} and is billed as extra usage, separate from your plan.", "将切换到 {model}，并在套餐之外额外收费。"],
  ["요금제와 별도로 추가 요금이 들어요.", "Billed as extra usage, separate from your plan.", "在套餐之外额外收费。"],
  ["새로 여는 Claude 대화에도 켜진 채로 시작해요.", "New Claude chats will start with it on too.", "新打开的 Claude 对话也会默认开启。"],
  ["새로 여는 Codex 대화에도 적용돼요.", "Also applies to new Codex chats.", "也会应用于新打开的 Codex 对话。"],
  ["여기에 놓으면 첨부돼요", "Drop to attach", "放在这里即可附加"],
  ["첨부 빼기", "remove attachment", "移除附件"],
  ["크게 보기", "view larger", "查看大图"],
  ["이 이미지를 열 수 없어요.", "Could not open this image.", "无法打开这张图片。"],
  ["파일은 한 번에 10개까지 첨부할 수 있어요.", "Attach up to 10 files at a time.", "一次最多附加 10 个文件。"],
  ["20MB보다 큰 파일은 첨부할 수 없어요.", "Files over 20 MB cannot be attached.", "不能附加超过 20 MB 的文件。"],
  ["첨부한 파일을 저장하지 못했어요", "Could not save the attached file", "未能保存附加的文件"],
  ["알림 받는 휴대폰", "Phones with notifications", "接收通知的手机"],
  ["휴대폰", "Phone", "手机"],
  ["알림 끄기", "Turn off", "关闭通知"],
  ["휴대폰 페이지에서 [알림 받기]를 누르면 AI 작업이 끝나거나 답을 기다릴 때 알려 줘요.", "Tap [Notify me] on the phone page to be told when AI work finishes or waits for you.", "在手机页面点按[接收通知]，AI 工作完成或等待回复时会通知你。"],
  ["아직 없어요", "None yet", "暂无"],
  ["SSH로 연결하기 (고급)", "Connect over SSH (advanced)", "通过 SSH 连接（高级）"],
  ["휴대폰 SSH 앱(Termius 등)에서 이 컴퓨터에 로그인한 뒤 아래 명령을 입력하면 글자 터미널로 열려요. 컴퓨터에서 원격 로그인(SSH)을 켜야 해요.", "Sign in to this computer from a phone SSH app (Termius and others) and run the command below to open a text terminal. Remote Login (SSH) must be on.", "在手机 SSH 应用（如 Termius）中登录这台电脑并输入下面的命令，即可打开文字终端。需要开启远程登录（SSH）。"],
  ["사용자 이름", "User name", "用户名"],
  ["주소", "Address", "地址"],
  ["명령", "Command", "命令"],
  ["복사됨", "Copied", "已复制"],
  ["복사 못 함", "Copy failed", "复制失败"],
  ['토큰 기록', 'Token history', '令牌记录'],
  ['토큰 기록 닫기', 'Close token history', '关闭令牌记录'],
  ['이 대화', 'This chat', '此对话'],
  ['이 대화 {tokens}', 'This chat {tokens}', '此对话 {tokens}'],
  ['이 대화에선 안 씀', 'Not used in this chat', '此对话未使用'],
  ['한도 임박', 'Near the limit', '接近上限'],
  ['한도 사용률', 'limit used', '额度使用率'],
  ['5시간', '5h', '5小时'],
  ['주간', 'Weekly', '每周'],
  ['5시간 한도', '5-hour limit', '5小时额度'],
  ['주간 한도', 'Weekly limit', '每周额度'],
  ['{minutes}분 뒤 초기화', 'resets in {minutes}m', '{minutes}分钟后重置'],
  ['{hours}시간 {minutes}분 뒤 초기화', 'resets in {hours}h {minutes}m', '{hours}小时{minutes}分钟后重置'],
  ['{days}일 뒤 초기화', 'resets in {days}d', '{days}天后重置'],
  ['컨텍스트', 'Context', '上下文'],
  ['AI가 이미 이 메시지를 읽고 작업 중이에요', 'The AI already took this message and is working on it', 'AI 已读取这条消息并正在处理'],
  ['보내기를 취소하는 중…', 'Taking the message back…', '正在撤回消息…'],
  ['보내기 취소', 'Unsend', '撤回'],
  ['여기서 멈췄어요', 'Stopped here', '在这里停止了'],
  ['Claude 계정', 'Claude account', 'Claude 账户'],
  ['옵션', 'Options', '选项'],
  ['권한', 'Permissions', '权限'],
  ['더 빨리 답해요', 'Answers faster', '回答更快'],
  ['더 빨리 답해요 · 추가 요금이 들어요', 'Answers faster · billed extra', '回答更快 · 额外收费'],
  ['CLI 설정', 'CLI settings', 'CLI 设置'],
  ['CLI 설정 따름', 'Follow CLI settings', '跟随 CLI 设置'],
  ['이 컴퓨터의 {ai} 설정을 그대로 써요.', 'Uses this computer\'s {ai} settings as they are.', '直接使用这台电脑上的 {ai} 设置。'],
  ['설정 파일에는 ‘{name}’으로 되어 있어요. 폴더 설정에 따라 다를 수 있어요.', 'The settings file says “{name}”. A folder\'s own settings may differ.', '设置文件中为“{name}”。文件夹自身的设置可能不同。'],
  ['계획만 세우기', 'Plan only', '仅制定计划'],
  ['계획만 세우고 파일은 고치지 않아요.', 'Plans the work and changes no files.', '只制定计划，不修改文件。'],
  ['항상 묻기', 'Always ask', '始终询问'],
  ['파일을 고치거나 명령을 실행하기 전에 물어요.', 'Asks before changing files or running commands.', '修改文件或运行命令前会询问。'],
  ['편집 허용', 'Allow edits', '允许编辑'],
  ['파일은 묻지 않고 고치고, 그 밖의 일은 물어요.', 'Changes files without asking and asks for anything else.', '修改文件时不询问，其他操作会询问。'],
  ['자동', 'Auto', '自动'],
  ['Claude가 판단해서 진행하고, 위험해 보이는 일은 막아요.', 'Claude decides as it goes and blocks what looks risky.', 'Claude 自行判断并继续，会阻止看起来有风险的操作。'],
  ['권한 우회', 'Bypass permissions', '绕过权限'],
  ['묻지 않고 파일을 고치고 명령을 실행해요. 믿을 수 있는 폴더에서만 쓰세요.', 'Changes files and runs commands without asking. Use it only in folders you trust.', '不经询问就修改文件并运行命令。请仅在信任的文件夹中使用。'],
  ['파일을 고치지 말고 계획만 세우라고 지시해요. 고치는 것을 막지는 않아요.', 'Tells it to plan and change no files. Changes are not blocked.', '指示它只制定计划、不修改文件，但不会阻止修改。'],
  ['읽기만', 'Read only', '只读'],
  ['파일을 읽기만 하고, 그 밖의 일은 물어요.', 'Only reads files and asks for anything else.', '只读取文件，其他操作会询问。'],
  ['필요할 때 묻기', 'Ask when needed', '需要时询问'],
  ['작업 폴더 안에서는 고치고, 벗어나는 일은 물어요.', 'Makes changes in the working folder and asks before going beyond it.', '可在工作文件夹内修改，超出范围时会询问。'],
  ['자동 검토', 'Auto review', '自动审核'],
  ['작업 폴더 안에서는 고치고, 벗어나는 일은 자동 검토가 정해요.', 'Makes changes in the working folder; an automatic review decides on anything beyond it.', '可在工作文件夹内修改，超出范围的操作由自动审核决定。'],
  ['확인도 샌드박스도 없이 이 컴퓨터에서 실행해요. 믿을 수 있는 폴더에서만 쓰세요.', 'Runs on this computer with no approvals and no sandbox. Use it only in folders you trust.', '在这台电脑上运行，没有确认也没有沙盒。请仅在信任的文件夹中使用。'],
  ['지난번에 고른 Claude 계정을 쓸 수 없어서 ‘{name}’으로 시작해요.', 'The Claude account you chose last time can\'t be used, so this chat starts with “{name}”.', '上次选择的 Claude 账户无法使用，将使用“{name}”开始。'],
  ['지난번에 고른 권한(‘{name}’)을 쓸 수 없어서 CLI 설정을 따라요.', 'The permission you chose last time (“{name}”) isn\'t available, so the CLI settings are used.', '上次选择的权限（“{name}”）不可用，将跟随 CLI 设置。'],
  ['고른 권한을 지금 {ai}에서 쓸 수 없어요. 다른 권한을 골라 주세요.', '{ai} can\'t use the chosen permission now. Choose another one.', '{ai} 目前无法使用所选权限。请选择其他权限。'],
  ['{ai}가 계획 모드로 바뀐 것을 확인하지 못해서 보내지 않았어요.', 'It was not sent, because {ai} was not seen switching to Plan mode.', '未能确认 {ai} 已切换到计划模式，因此没有发送。'],
  ['이 프로필은 한도를 알 수 없어요', 'Limits aren\'t available for this profile', '无法获知此配置文件的限额'],
  ['이 종류의 터미널에서는 실행 중인 대화의 계정을 바꿀 수 없어요', 'The account of a running chat can\'t be changed in this kind of terminal', '此类终端无法更换进行中对话的账号'],
  ['계정을 바꾸는 중이에요', 'The account is being changed', '正在更换账号'],
  ['백그라운드 작업이 끝나면 바꿀 수 있어요', 'You can change it once the background work ends', '后台任务结束后即可更换'],
  ['Claude 계정 바꾸기 · 지금 {name}', 'Change Claude account · now {name}', '更换 Claude 账号 · 当前 {name}'],
  ['이 대화가 시작한 백그라운드 작업이 아직 돌고 있어요. 끝난 뒤 바꿔 주세요.', 'Background work started by this chat is still running. Change the account once it ends.', '此对话启动的后台任务仍在运行。请在结束后再更换。'],
  ['이미 이 계정을 쓰고 있어요.', 'This chat already uses this account.', '此对话已在使用该账号。'],
  ['이 대화가 지금 쓰는 계정을 확인하지 못했어요. 잠시 뒤 다시 골라 주세요.', 'Couldn\'t tell which account this chat uses now. Please choose again in a moment.', '无法确认此对话当前使用的账号。请稍后重新选择。'],
  ['그 계정에서 이 대화를 열어 보지 못했어요. 지금 계정은 그대로예요.', 'That account couldn\'t open this conversation. The current account is unchanged.', '该账号无法打开此对话。当前账号保持不变。'],
  ['지금 켜져 있는 Claude가 끝나지 않아서 바꾸지 않았어요.', 'The running Claude did not close, so nothing was changed.', '正在运行的 Claude 未能退出，因此未作更改。'],
  ['그 계정에서 Claude가 켜지지 않았어요.', 'Claude did not start on that account.', 'Claude 未能在该账号上启动。'],
  ['그 계정의 Claude가 준비하다가 꺼졌어요.', 'Claude on that account closed while starting.', '该账号的 Claude 在启动时退出了。'],
  ['그 계정의 Claude가 너무 오래 준비되지 않았어요.', 'Claude on that account took too long to get ready.', '该账号的 Claude 长时间未就绪。'],
  ['Claude가 고른 계정이 아닌 다른 계정으로 켜졌어요.', 'Claude started on an account other than the one you chose.', 'Claude 启动时使用的不是您选择的账号。'],
  ['계정을 바꾸지 않기로 골랐어요.', 'You chose not to change the account.', '您选择了不更换账号。'],
  ['터미널이 닫혔어요.', 'The terminal was closed.', '终端已关闭。'],
  ['바꾸는 중에 앱이 다시 시작됐어요.', 'The app restarted during the change.', '更换过程中应用重新启动了。'],
  ['모델 {name} (그 계정의 기본 모델로 시작해요)', 'model {name} (starts on that account\'s default model)', '模型 {name}（将使用该账号的默认模型）'],
  ['추론 강도 {name}', 'effort {name}', '推理强度 {name}'],
  ['Fast (요금이 따로 들어서 꺼진 채로 시작해요)', 'Fast (billed separately, so it starts off)', 'Fast（单独计费，因此默认关闭）'],
  ['권한 우회 (다시 물어봐요)', 'bypassing permissions (Claude will ask again)', '绕过权限（Claude 将重新询问）'],
  ['실행 옵션 {name}', 'launch option {name}', '启动选项 {name}'],
  ['고르면 바꾸기 전에 달라지는 점을 먼저 보여 드려요.', 'Choosing one first shows what will change.', '选择后会先说明将发生的变化。'],
  ['계정 목록', 'Accounts', '账号列表'],
  ['이어질 수 있는지 확인하는 중…', 'Checking what carries over…', '正在确认可延续的内容…'],
  ['{name} 계정의 사용량을 써요.', 'Uses the {name} account\'s limits.', '将使用 {name} 账号的用量。'],
  ['지금까지의 대화 전체가 {name} 계정으로 전달되고, 그 계정의 사용량을 써요.', 'The whole conversation so far is sent to the {name} account, and it uses that account\'s limits.', '到目前为止的整个对话都会发送给 {name} 账号，并使用该账号的用量。'],
  ['이 터미널의 Claude를 끝내고 그 계정으로 다시 켜요.', 'Claude in this terminal is closed and started again on that account.', '此终端中的 Claude 会退出，并以该账号重新启动。'],
  ['이어지지 않는 것: {list}', 'Not carried over: {list}', '不会延续：{list}'],
  ['{name} 계정으로 이어 가기', 'Continue with {name}', '使用 {name} 账号继续'],
  ['이 계정은 본 창의 설정 › 연결에서 다시 로그인해 주세요.', 'Sign in to this account again in the main window: Settings › Connections.', '请在主窗口的“设置 › 连接”中重新登录此账号。'],
  ['{name} 계정으로 계속해요.', 'This chat goes on with {name}.', '此对话继续使用 {name} 账号。'],
  ['Claude가 이 대화를 다른 계정에서 이어도 되는지 묻고 있어요. 답하면 이어서 바꿔요.', 'Claude asks whether this conversation may go on with another account. Answer it to continue the change.', 'Claude 正在询问是否可以用其他账号继续此对话。回答后将继续更换。'],
  ['Claude에 로그인해야 해요. 답하면 이어서 바꿔요.', 'Claude needs you to sign in. The change goes on after that.', 'Claude 需要登录。完成后将继续更换。'],
  ['Claude가 이 폴더를 믿어도 되는지 묻고 있어요. 답하면 이어서 바꿔요.', 'Claude asks whether to trust this folder. Answer it to continue the change.', 'Claude 正在询问是否信任此文件夹。回答后将继续更换。'],
  ['Claude가 시작하기 전에 묻고 있어요. 답하면 이어서 바꿔요.', 'Claude has a question before it starts. Answer it to continue the change.', 'Claude 启动前有问题需要确认。回答后将继续更换。'],
  ['터미널에서 보기', 'Show in the terminal', '在终端中查看'],
  ['{name} 계정으로 돌아가는 중…', 'Going back to {name}…', '正在恢复到 {name} 账号…'],
  ['{name} 계정으로 바꾸는 중… 쓰는 글은 준비되면 보낼게요.', 'Changing to {name}… What you write is sent once it is ready.', '正在更换为 {name} 账号… 您写的内容会在就绪后发送。'],
  ['지금은 이 터미널에 Claude가 켜져 있지 않아요.', 'Claude is not running in this terminal now.', '此终端中目前没有运行 Claude。'],
  ['{name} 계정으로 다시 열기', 'Open again with {name}', '使用 {name} 账号重新打开'],
  ['이 대화의 기록을 찾거나 읽지 못해서 바꾸지 않았어요. 지금 계정은 그대로예요.', 'The record of this conversation could not be found or read, so nothing was changed. The current account is unchanged.', '未能找到或读取此对话的记录，因此未作更改。当前账号保持不变。'],
  ['이 대화는 처음 연 폴더를 떠나 다른 폴더(워크트리나 /cd)에서 일하고 있어서 계정을 바꿀 수 없어요.', 'This chat left the folder it was opened in and works in another one (a worktree or /cd), so its account can\'t be changed.', '此对话已离开最初打开的文件夹，正在其他文件夹中工作（工作树或 /cd），因此无法更换账号。'],
  ['Claude의 화면을 알아보지 못했어요. 터미널을 확인해 주세요. 준비되면 이어서 바꿔요.', 'Claude shows something Whitebox does not recognize. Please check the terminal. The change goes on once Claude is ready.', '无法识别 Claude 当前的界面。请查看终端，Claude 就绪后将继续更换。'],
  ['{name} 계정으로 돌아가기', 'Go back to {name}', '返回 {name} 账号'],
  ['그만 기다리기', 'Stop waiting', '不再等待'],
  ['계정을 되돌리지 못했어요. 잠시 뒤 다시 눌러 주세요.', 'Couldn\'t go back to the account. Please press again in a moment.', '未能返回原账号。请稍后再按一次。'],
  ['계정을 바꾸고 나서 보낼게요', 'Will be sent after the account is changed', '更换账号后发送'],
  ['계정을 바꾸지 못해서 아직 보내지 않았어요', 'Not sent yet: the account was not changed', '账号未能更换，因此尚未发送'],
  ['Claude 계정을 {from}에서 {to}로 바꿨어요', 'Claude account changed from {from} to {to}', 'Claude 账号已从 {from} 更换为 {to}'],
  ['다시 로그인해야 쓸 수 있어요 · 누르면 로그인 터미널이 열려요', 'Sign in again to use it · press to open its sign-in terminal', '需要重新登录才能使用 · 点按可打开登录终端'],
  ['고른 Claude 계정의 폴더를 찾을 수 없어요. 다른 계정을 골라 주세요.', 'The folder of the chosen Claude account was not found. Choose another account.', '找不到所选 Claude 账户的文件夹。请选择其他账户。'],
  ['고른 Claude 계정은 다시 로그인해야 해요. 계정 목록에서 누르면 로그인 터미널이 열려요.', 'The chosen Claude account has to be signed in again. Press it in the account list to open its sign-in terminal.', '所选 Claude 账户需要重新登录。在账户列表中点按它可打开登录终端。'],
  ['다른 계정의 세션이라 Claude가 보내지 않았어요', 'Claude sent nothing: this session belongs to another account', 'Claude 未发送：此会话属于另一个账户'],
  ['다음에 보내는 글은 쓸 계정을 고르는 데만 쓰이고 AI에는 가지 않아요. 계정을 고른 뒤 하려던 말을 다시 보내 주세요.', 'Your next message only picks the account to use and does not reach the AI. Once the account is chosen, send what you meant to say again.', '下一条消息只用于选择账户，不会发给 AI。选好账户后请重新发送你想说的话。'],
  ['그 글 지우고 보내기', 'Clear it and send', '清除后发送'],
  ['출력 없음', 'No output', '没有输出'],
  ['AI가 묻고 있어요', 'The AI is asking', 'AI 正在提问'],
  ['답 보내기', 'Send answer', '发送回答'],
  ['로그인이 필요해요', 'Sign-in needed', '需要登录'],
  ['AI가 고르기를 기다려요', 'The AI waits for your choice', 'AI 正在等待选择'],
  ['AI가 터미널에서 답을 기다려요', 'The AI waits for an answer in the terminal', 'AI 正在终端中等待回答'],
  ['로그인 페이지 열기', 'Open the sign-in page', '打开登录页面'],
  ['로그인 페이지가 코드를 주면 여기에 붙여 넣어 주세요.', 'If the sign-in page gives a code, paste it here.', '如果登录页面给出代码，请粘贴到这里。'],
  ['로그인 코드', 'Sign-in code', '登录代码'],
  ['코드 보내기', 'Send code', '发送代码'],
  ['다음 질문으로', 'Next', '下一个'],
  ['터미널 입력창에 다른 글이 함께 있어서 취소하지 않았어요.', 'Other text was in the terminal input box, so the message was not taken back.', '终端输入框里还有其他文字，所以没有撤回。'],
  ["AI 계정의 5시간 · 주간 사용 한도를 확인합니다.", "Check the 5-hour and weekly usage limits of your AI accounts.", "查看 AI 账户的 5 小时和每周使用额度。"],
  ["기본 프로필", "Default profile", "默认配置"],
  ["값 없음", "No value", "暂无数值"],
  ["읽는 중…", "Reading…", "读取中…"],
  ["사용량을 불러오는 중…", "Loading usage…", "正在加载用量…"],
  ["사용량을 읽지 못했어요", "Could not read the usage", "无法读取用量"],
  ["사용량을 읽지 못했어요. 잠시 뒤 다시 읽어요", "Could not read the usage. Trying again shortly", "无法读取用量，稍后会重试"],
  ["사용량 서버에서 못 읽었어요. 잠시 뒤 다시 읽어요", "The usage server did not answer. Trying again shortly", "无法从用量服务器读取，稍后会重试"],
  ["한동안 안 써서 최신 값을 못 읽었어요", "Not used for a while, so no newer value", "有一段时间没用了，无法读取最新数值"],
  ["로그인은 돼 있는데 로그인 정보를 못 읽었어요", "Signed in, but the sign-in could not be read", "已登录，但无法读取登录信息"],
  ["한동안 안 쓴 프로필은 최신 값을 못 읽어요. Claude를 그 프로필로 한 번 쓰면 다시 보여요.", "A profile not used for a while has no newer value. Use Claude once with that profile and it shows again.", "一段时间未使用的配置无法读取最新数值。用该配置使用一次 Claude 即可重新显示。"],
  ["Claude 프로필을 찾지 못했어요", "No Claude profile found", "未找到 Claude 配置"],
  ["아직 기록된 사용량이 없어요. Codex를 한 번 쓰면 보여요", "No usage recorded yet. Use Codex once and it shows here", "还没有用量记录。使用一次 Codex 后会显示"],
  ["재로그인 필요", "Sign in again", "需要重新登录"],
  ["로그인 기한이 지났어요", "The sign-in has expired", "登录已过期"],
  ["{name} 프로필 로그인", "Sign in to profile {name}", "登录配置 {name}"],
  ["로그인", "Sign in", "登录"],
  ["숨기기", "Hide", "隐藏"],
  ["다시 보이기", "Show", "重新显示"],
  ["{name} 프로필 숨기기", "Hide profile {name}", "隐藏配置 {name}"],
  ["{name} 프로필 다시 보이기", "Show profile {name} again", "重新显示配置 {name}"],
  ["{name} 프로필을 숨겼어요", "Profile {name} is hidden", "已隐藏配置 {name}"],
  ["{name} 프로필을 다시 보이게 했어요", "Profile {name} is shown again", "已重新显示配置 {name}"],
  ["숨긴 프로필 {count}개", "Hidden profiles: {count}", "已隐藏的配置：{count}"],
  ["Claude 프로필을 모두 숨겼어요. 아래 숨긴 프로필에서 다시 보이게 할 수 있어요.", "Every Claude profile is hidden. Show them again under Hidden profiles below.", "所有 Claude 配置都已隐藏。可以在下方的已隐藏配置中重新显示。"],
  ["숨기지 못했어요. 설정을 저장할 수 없어요.", "Could not hide it: the setting could not be saved.", "无法隐藏：设置保存失败。"],
  ["다시 보이게 하지 못했어요. 설정을 저장할 수 없어요.", "Could not show it: the setting could not be saved.", "无法重新显示：设置保存失败。"],
  ["다른 터미널을 만드는 중이에요. 잠시 뒤 다시 눌러 주세요.", "Another terminal is being opened. Press again in a moment.", "正在打开另一个终端，请稍后再按。"],
  ['{hours}시간 전 값', 'as of {hours}h ago', '{hours}小时前的值'],
  ['{days}일 전 값', 'as of {days}d ago', '{days}天前的值'],
  ['{minutes}분 전 값', 'as of {minutes}m ago', '{minutes}分钟前的值'],
  ['다음 답이 오면 컨텍스트 크기를 보여 줘요', 'The context size shows after the next reply', '下一次回复后显示上下文大小'],
  ['지금 하던 작업을 멈춰요', 'Stops what the AI is doing now', '停止 AI 当前的工作'],
  ['{h}시간 {m}분', '{h}h {m}m', '{h}小时{m}分'], ['{m}분 {s}초', '{m}m {s}s', '{m}分{s}秒'], ['{s}초', '{s}s', '{s}秒'],
  ['확인할 답이 있는 터미널 목록', 'Terminals with an answer to check', '有待确认回答的终端'], ['답 내용을 찾지 못했어요', 'Could not find the answer text', '未找到回答内容'],
  ['방금', 'just now', '刚刚'], ['{n}분 전', '{n}m ago', '{n}分钟前'], ['{n}시간 전', '{n}h ago', '{n}小时前'], ['{n}일 전', '{n}d ago', '{n}天前'], ['요청', 'Request', '请求'],
  ['이 대화가 쓰는 컨텍스트와 계정의 사용 한도', "This conversation's context and the account's usage limits", '此对话的上下文与账户用量额度'],
  ['오늘', 'Today', '今天'],
  ['제목 없는 요청', 'Untitled request', '无标题请求'],
  ['요약 토큰 {tokens}', 'summary {tokens}', '摘要 {tokens}'],
  ['최근 7일', 'Last 7 days', '最近7天'],
  ['Claude 작업', 'Claude work', 'Claude 工作'],
  ['Codex 작업', 'Codex work', 'Codex 工作'],
  ['요약 분석', 'Summary analysis', '摘要分析'],
  ['최근 7일 · AI별', 'Last 7 days · by AI', '最近7天 · 按 AI'],
  ['요청별 · 최신순', 'By request · newest first', '按请求 · 最新优先'],
  ['작업 토큰', 'Work tokens', '工作令牌'],
  ['추론 강도', 'Reasoning effort', '推理强度'],
  ['아직 기록된 요청이 없어요. 답이 끝날 때마다 여기에 쌓입니다.', 'No requests recorded yet. Each finished reply is added here.', '尚无记录的请求。每次回复完成后会记录在此。'],
  ['작업 토큰은 AI가 이 대화에서 쓴 양(입력·출력·캐시 포함), 요약은 Whitebox가 요약을 만드는 데 쓴 양입니다. 한도 %는 계정 기준이라 다른 대화와 합산됩니다.', 'Work tokens are what the AI used in this chat (input, output and cache). Summary tokens are what Whitebox used to summarize. Limit % is per account, so it includes other chats.', '工作令牌是 AI 在此对话中的用量（含输入、输出与缓存），摘要令牌是 Whitebox 生成摘要的用量。额度百分比按账户计算，包含其他对话。'],
  ['길게 눌러 끌어서 순서 변경 · Alt+↑/↓', 'Hold and drag to reorder · Alt+↑/↓', '长按拖动以调整顺序 · Alt+↑/↓'],
  ['답과 핵심 설명', 'Answer and explanation', '答案与核心说明'],
  ['기록 시점', 'Recorded at', '记录时间'],
  ['과거 명령 · 현재 실행 안내 아님', 'Historical command · not current instructions', '历史命令 · 非当前操作指南'],
  ['당시 명령 보기', 'Show historical command', '查看当时命令'],
  ['기록 당시 명령 · 현재 적용 여부는 별도 확인', 'Command at record time · check present applicability', '记录时的命令 · 当前适用性需另行确认'],
  ['먼저 할 판단', 'First decision', '优先判断'],
  ['답해야 할 질문', 'Question to answer', '需要回答的问题'],
  ['분석 사고량 (effort)', 'Analysis effort', '分析推理强度 (effort)'],
  ['화면 글꼴', 'Interface font', '界面字体'],
  ['답변 완료 · 요약 준비 중…', 'Reply done · preparing the summary…', '回复完成 · 正在准备摘要…'],
  ['요약하지 못했어요 · AI 원문', 'No summary · original reply', '未能生成摘要 · AI 原文'],
  ['AI 답변 · 짧아서 그대로 보여요', 'AI reply · shown as written (short)', 'AI 回复 · 较短，按原文显示'],
  ['다시 요약', 'Summarize again', '重新摘要'],
  ['사용 한도에 걸려 요약하지 못했어요. 한도가 풀린 뒤 다시 요약해 주세요.', 'The usage limit stopped this summary. Summarize again once it resets.', '受用量上限影响未能摘要。额度恢复后请重新摘要。'],
  ['분석에 쓰는 AI에 로그인되어 있지 않거나 권한이 없어요. 설정 → 이해 · 검토에서 분석 서비스를 확인해 주세요.', 'The analysis AI is not signed in or lacks access. Check the analysis service in Settings → Review.', '分析所用的 AI 未登录或无权限。请在设置 → 理解 · 审查中检查分析服务。'],
  ['요약이 내용 검사를 통과하지 못했어요. 아래는 AI 원문입니다.', 'The summary failed its content check. The original reply is below.', '摘要未通过内容检查。以下为 AI 原文。'],
  ['요약 중 오류가 나서 한 번 더 시도했지만 실패했어요. 아래는 AI 원문입니다.', 'The summary hit an error and failed again on retry. The original reply is below.', '摘要出错，重试后仍失败。以下为 AI 原文。'],
  ['요약하지 못했어요', 'No summary', '未能生成摘要'],
  ['아래 카드에서 AI 원문과 이유를 확인하고 다시 요약할 수 있어요.', 'See the original reply and the reason below; you can summarize again.', '可在下方卡片查看 AI 原文和原因，并重新摘要。'],
  ['답변이 도착했어요', 'Reply arrived', '回复已到达'],
  ['짧은 답이라 요약 없이 그대로 보여 드려요.', 'Short reply, shown as written without a summary.', '回复较短，按原文显示，不做摘要。'],
  ['요약 실패', 'Summary failed', '摘要失败'],
  ['요약 필요 없음', 'No summary needed', '无需摘要'],
  ['테스트 실행 중', 'Running tests', '正在运行测试'], ['테스트 결과 확인 중', 'Checking test results', '正在查看测试结果'],
  ['빌드 중', 'Building', '正在构建'], ['빌드 결과 확인 중', 'Checking the build', '正在查看构建结果'],
  ['패키지 설치 중', 'Installing packages', '正在安装依赖'], ['설치 결과 확인 중', 'Checking the install', '正在查看安装结果'],
  ['git 실행 중', 'Running git', '正在运行 git'], ['git 결과 확인 중', 'Checking git output', '正在查看 git 结果'],
  ['파일 읽는 중', 'Reading files', '正在读取文件'], ['읽은 내용 정리 중', 'Going through what it read', '正在整理读取内容'],
  ['코드 검색 중', 'Searching the code', '正在搜索代码'], ['검색 결과 확인 중', 'Checking search results', '正在查看搜索结果'],
  ['파일 수정 중', 'Editing files', '正在修改文件'], ['수정 내용 확인 중', 'Checking the edit', '正在检查修改'],
  ['웹에서 확인 중', 'Checking the web', '正在查看网页'], ['웹 결과 정리 중', 'Going through web results', '正在整理网页结果'],
  ['도움 AI가 작업하는 중', 'A helper AI is working', '辅助 AI 正在工作'], ['도움 AI 결과 확인 중', 'Checking helper AI results', '正在查看辅助 AI 结果'],
  ['작업 계획 정리 중', 'Updating the plan', '正在整理计划'], ['질문 준비 중', 'Preparing a question', '正在准备问题'],
  ['스킬 실행 중', 'Running a skill', '正在运行技能'], ['스킬 결과 확인 중', 'Checking skill results', '正在查看技能结果'],
  ['연결 도구 사용 중', 'Using a connected tool', '正在使用连接的工具'], ['도구 결과 확인 중', 'Checking tool results', '正在查看工具结果'],
  ['명령 실행 중', 'Running a command', '正在运行命令'], ['명령 결과 확인 중', 'Checking command output', '正在查看命令输出'],
  ['도구 사용 중', 'Using a tool', '正在使用工具'], ['생각 중', 'Thinking', '正在思考'], ['답변 작성 중', 'Writing the answer', '正在撰写回答'],
  ['백그라운드 결과 기다리는 중', 'Waiting for background results', '正在等待后台结果'], ['백그라운드 결과 확인 중', 'Checking background results', '正在查看后台结果'],
  ['모니터 켜는 중', 'Starting a monitor', '正在启动监视'], ['모니터 결과 확인 중', 'Checking monitor output', '正在查看监视结果'],
  ['대화 압축 중', 'Compacting the conversation', '正在压缩对话'], ['오류가 나서 다시 시도하는 중', 'Retrying after an error', '出错后正在重试'],
  ['사용 한도가 풀리길 기다리는 중', 'Waiting for the usage limit to reset', '正在等待用量额度恢复'],
  ['대화가 길어져 앞부분을 줄이고 있어요. 끝나면 이어서 작업해요.', 'The conversation got long, so the AI is condensing the earlier part. It continues right after.', '对话较长，正在精简前面的内容。完成后会继续工作。'],
  ['AI 서비스 응답에 문제가 있어 자동으로 다시 시도하고 있어요.', 'The AI service had a problem responding; retrying automatically.', 'AI 服务响应出现问题，正在自动重试。'],
  ['한도가 풀리면 AI가 자동으로 이어서 작업해요.', 'The AI continues automatically once the limit resets.', '额度恢复后 AI 会自动继续工作。'],
  ['도움 AI {count}개 작업 중', '{count} helper AIs working', '{count} 个辅助 AI 正在工作'],
  ['답변 완료 · 도움 AI {count}개 실행 중', 'Reply done · {count} helper AIs running', '回复完成 · {count} 个辅助 AI 运行中'],
  ['답변 완료 · 도움 AI 실행 중', 'Reply done · a helper AI is running', '回复完成 · 辅助 AI 运行中'],
  ['답변 완료 · 백그라운드 작업 {count}개 실행 중', 'Reply done · {count} background tasks running', '回复完成 · {count} 个后台任务运行中'],
  ['답변 완료 · 백그라운드 작업 실행 중', 'Reply done · a background task is running', '回复完成 · 后台任务运行中'],
  ['답변은 끝났고 백그라운드 작업만 실행 중이에요', 'The reply is done; only background work is running', '回复已结束，仅后台任务仍在运行'],
  ['다음 요청을 지금 보내도 돼요. 작업이 끝나면 AI가 결과를 받아 이어서 작업해요.', 'You can send your next request now. The AI picks up the results when the work finishes.', '现在就可以发送下一个请求。任务完成后 AI 会接收结果并继续。'],
  ['다음 요청을 지금 보내도 돼요. 작업은 계속 실행 중이에요.', 'You can send your next request now. The work keeps running.', '现在就可以发送下一个请求。任务仍在运行。'],
  ['이름 없는 명령', 'Unnamed command', '未命名命令'], ['이름 없는 모니터', 'Unnamed monitor', '未命名监视'], ['이름 없는 도움 AI', 'Unnamed helper AI', '未命名辅助 AI'],
  ['외 {count}개', 'and {count} more', '等 {count} 个'],
  ['방금 시작했어요', 'Just started', '刚刚开始'], ['{minutes}분째 작업 중', 'Working for {minutes} min', '已工作 {minutes} 分钟'],
  ['{hours}시간 {minutes}분째 작업 중', 'Working for {hours} h {minutes} min', '已工作 {hours} 小时 {minutes} 分钟'],
  ['도구 {count}번 사용', '{count} tool calls', '已使用工具 {count} 次'], ['파일 {count}개 수정', '{count} files edited', '已修改 {count} 个文件'],
  ['백그라운드 {count}개 실행 중', '{count} running in background', '后台运行 {count} 个'],
  ['AI가 질문했어요. 터미널에서 답해 주세요.', 'The AI asked a question. Answer it in the terminal.', 'AI 提了一个问题。请在终端中回答。'],
  ['AI가 파일 수정 허락을 기다려요', 'The AI is waiting for approval to edit a file', 'AI 正在等待修改文件的批准'],
  ['AI가 웹 접속 허락을 기다려요', 'The AI is waiting for approval to access the web', 'AI 正在等待访问网页的批准'],
  ['AI가 연결 도구 사용 허락을 기다려요', 'The AI is waiting for approval to use a connected tool', 'AI 正在等待使用连接工具的批准'],
  ['AI가 도움 AI 실행 허락을 기다려요', 'The AI is waiting for approval to start a helper AI', 'AI 正在等待启动辅助 AI 的批准'],
  ['AI가 스킬 실행 허락을 기다려요', 'The AI is waiting for approval to run a skill', 'AI 正在等待运行技能的批准'],
  ['AI가 명령 실행 허락을 기다려요', 'The AI is waiting for approval to run a command', 'AI 正在等待运行命令的批准'],
  ["메뉴 등 화면 글자 · 터미널 글꼴은 따로 설정", "Menus and other screen text · the terminal font is set separately", "菜单等界面文字 · 终端字体单独设置"],
  ['Pretendard (한글·영문 가독성)', 'Pretendard (Korean & Latin)', 'Pretendard（韩文与英文易读）'],
  ['시스템 기본', 'System default', '系统默认'],
  ['Geist (이전 글꼴)', 'Geist (previous font)', 'Geist（以前的字体）'],
  ['낮을수록 요약이 빨리 나옵니다 · Claude 분석에 적용', 'Lower returns summaries sooner · applies to Claude analysis', '越低摘要越快 · 适用于 Claude 分析'],
  ['낮음 · 빠름 (권장)', 'Low · fast (recommended)', '低 · 快（推荐）'],
  ['보통', 'Medium', '中'],
  ['높음 · 느림', 'High · slow', '高 · 慢'],
  ['터미널 AI 설정 따르기', 'Same as the terminal AI', '跟随终端 AI 设置'],
  ['답변의 권장', 'Recommended in the reply', '回复中的建议'],
  ['다음 요청이 필요한가요?', 'Is another request needed?', '是否需要后续请求？'],
  ['보낼 수 있는 다음 요청', 'Suggested next request', '可发送的下一条请求'],
  ['상세 설명', 'Detailed explanation', '详细说明'],
  ['판단 근거', 'Decisive evidence', '判断依据'],
  ['필요한 다음 행동', 'Necessary next action', '必要的下一步'],
  ['기존 기록 재설명', 'Historical re-explanation', '历史记录重新说明'],
  ['실제 답', 'Answer', '实际答案'],
  ['핵심과 작동 방식', 'Key points and how it works', '核心与工作原理'],
  ['확인한 범위와 남은 점', 'Evidence limits and remaining questions', '确认范围与待确认事项'],
  ['도구 출력', 'Tool output', '工具输出'],
  ['대화 원문 기준', 'Based on the original conversation', '依据对话原文'],
  ['도구 실행 기록 기준', 'Based on recorded tool output', '依据工具执行记录'],
  ['대화 원문과 도구 실행 기록 기준', 'Based on the original conversation and tool output', '依据对话原文与工具执行记录'],
  ['추론', 'Inference', '推断'],
  ['확인 안 됨', 'Unknown', '尚未确认'],
  ['이전 분석 · 원문 재검토 전', 'Previous analysis · not rechecked against original records', '旧分析 · 尚未重新核对原文'],
  ['아래 내용은 이전 AI 분석의 설명입니다. 실제 답과 확인 범위를 함께 읽어 주세요.', 'This is an earlier AI explanation. Read the answer together with its evidence limits.', '以下为旧 AI 分析，请结合实际答案与确认范围阅读。'],
  ['보관된 글과 분석 보기', 'Read archived responses and analyses', '查看保留的文章与分析'],
  ['Jev로 분석 필요 여부 선별', 'Screen analysis needs with Jev', '用 Jev 筛选分析需求'],
  ['필요한 경우 선택한 AI가 원문 근거로 판단합니다.', 'When needed, the selected AI reviews the original evidence.', '需要时，由所选 AI 根据原始记录进行判断。'],
  ['API 키를 저장하면 Jev 선별을 켭니다. Jev는 작업 기록을 받아 분석 필요 여부만 선별하고, 필요한 경우 선택한 Claude 또는 Codex가 원문 근거로 판단합니다.', 'Saving an API key enables Jev screening. Jev screens whether the work record needs analysis; the selected Claude or Codex reviews the original evidence when needed.', '保存 API 密钥后启用 Jev 筛选。Jev 仅判断工作记录是否需要分析；需要时由所选 Claude 或 Codex 根据原始证据进行判断。'],
  ['Jev 선별 켜짐 · 판단: ', 'Jev screening on · Reviewer: ', 'Jev 筛选已开启 · 判断模型：'],
  ['Jev 선별 꺼짐 · 판단: ', 'Jev screening off · Reviewer: ', 'Jev 筛选已关闭 · 判断模型：'],
  ['LLM 호출 없음', 'No LLM call', '未调用 LLM'],
  ['LLM 분석 없이 작업 기록 표시', 'Work record shown without LLM analysis', '未进行 LLM 分析，仅显示工作记录'],
  ['이전 Jev 기록 · 재검토 필요', 'Previous Jev record · review needed', '旧 Jev 记录 · 需要重新审查'],
  ['이전 Jev 결과에는 LLM 판단이 없습니다. 다시 검토해 주세요.', 'This previous Jev result has no LLM judgment. Run review again.', '此旧 Jev 结果不包含 LLM 判断，请重新审查。'],
  ['분석 필요 여부 선별 사용량입니다. LLM 판단 사용량과 별도입니다.', 'Usage for screening analysis needs, separate from LLM review usage.', '分析需求筛选的用量，与 LLM 判断用量分开计算。'],
  ['이 터미널만 보기', 'Show only this terminal', '仅显示此终端'],
  ['확인 완료', 'Reviewed', '已查看'],
  ['답변 완료', 'Answer complete', '回答完成'],
  ['분석 설정', 'Analysis settings', '分析设置'],
  ['보기', 'Show', '显示'],
  ['저장된 API 키를 확인할 수 없습니다. 다시 저장해 주세요.', 'Could not read the saved API key. Please save it again.', '无法读取已保存的 API 密钥，请重新保存。'],
  ['API 키 저장됨', 'API key saved', 'API 密钥已保存'],
  ['저장된 키 사용 중 · 변경할 때만 입력', 'Saved key in use · enter only to replace', '正在使用已保存的密钥 · 仅更换时输入'],
  ['API 키가 저장되어 있습니다. 변경할 때만 새 키를 입력하세요.', 'Your API key is saved. Enter a new key only to replace it.', 'API 密钥已保存。仅在更换时输入新密钥。'],
  ['API 키 저장을 확인하지 못했습니다. 다시 시도해 주세요.', 'Could not confirm the API key was saved. Please retry.', '无法确认 API 密钥已保存，请重试。'],
  ['저장 중…', 'Saving…', '正在保存…'],
  ['설정 항목', 'Settings categories', '设置分类'],
  ['설정이 적용되었습니다.', 'Settings applied.', '设置已应用。'],
  ['설정', 'Settings', '设置'],
  ['일반', 'General', '常规'],
  ['연결', 'Connections', '连接'],
  ['단축키', 'Shortcuts', '快捷键'],
  ['모양', 'Appearance', '外观'],
  ['라이트', 'Light', '浅色'],
  ['다크', 'Dark', '深色'],
  ['시스템', 'System', '系统'],
  ['언어', 'Language', '语言'],
  ['완료', 'Done', '完成'],
  ['화면과 언어, 알림을 설정합니다.', 'Set appearance, language and notifications.', '设置外观、语言和通知。'],
  ['앱 전체에 적용할 테마', 'Theme used across the app', '应用整体主题'],
  ['화면 스타일', 'Style', '界面风格'],
  ['라이트·다크와 따로 고릅니다', 'Works with both light and dark', '可与浅色、深色任意搭配'],
  ['리퀴드 글래스', 'Liquid Glass', '液态玻璃'],
  ['메뉴와 설정 화면의 표시 언어', 'Language for menus and settings', '菜单和设置的显示语言'],
  ['입력 요청 알림', 'Input request notifications', '输入请求通知'],
  ['앱 업데이트', 'App updates', '应用更新'],
  ['편하게 읽고 입력할 수 있도록 조정합니다.', 'Adjust your terminal for comfortable reading and typing.', '调整终端，舒适地阅读和输入。'],
  ['글꼴', 'Font', '字体'],
  ['터미널에서 사용할 고정폭 글꼴', 'Monospaced font for terminals', '终端使用的等宽字体'],
  ['글자 크기', 'Font size', '字号'],
  ['모든 터미널에 적용', 'Apply to every terminal', '应用到所有终端'],
  ['글자 작게', 'Decrease font size', '减小字号'],
  ['글자 크게', 'Increase font size', '增大字号'],
  ['미리보기', 'Preview', '预览'],
  ['분석 방식과 사용할 AI를 선택합니다.', 'Choose how to analyze and which AI to use.', '选择分析方式和使用的 AI。'],
  ['새로운 작업 결과를 자동으로 분석', 'Automatically analyze new work results', '自动分析新的工作结果'],
  ['이해 · 검토에 사용할 AI', 'AI used for understanding and review', '用于理解和审查的 AI'],
  ['분석과 사용량 안내', 'Analysis and usage information', '分析和用量说明'],
  ['API 키 표시 전환', 'Show or hide API key', '显示或隐藏 API 密钥'],
  ['표시', 'Show', '显示'],
  ['숨기기', 'Hide', '隐藏'],
  ['자주 사용하는 동작을 빠르게 실행합니다.', 'Quickly run frequently used actions.', '快速执行常用操作。'],
  ['히스토리', 'History', '历史'],
  ['선택한 터미널', 'Selected terminal', '所选终端'],
  ['터미널 연결 중…', 'Connecting terminal…', '正在连接终端…'],
  ['내 작업 공간', 'My workspace', '我的工作区'],
  ['프로젝트 찾기', 'Find a project', '查找项目'],
  ['작업 공간', 'Workspace', '工作区'],
  ['패널 색 바꾸기', 'Change panel colour', '更改面板颜色'],
  ['패널 색', 'Panel colour', '面板颜色'],
  ['직접 고르기', 'Custom colour', '自定义颜色'],
  ["그룹", "Group", "分组"],
  ["그룹 이름", "Group name", "分组名称"],
  ["이름 바꾸기", "Rename", "重命名"],
  ["분할 풀기", "Ungroup", "取消分组"],
  ["터미널은 그대로", "terminals stay", "终端保留"],
  ["그룹 관리", "group options", "分组选项"],
  ["이 패널로 옮기기", "Move into this panel", "移入此面板"],
  ["원래 자리로 돌려놓기", "Put it back where it was", "放回原处"],
  ["별도 창에서 보는 중", "Open in its own window", "在单独窗口中"],
  ["그룹에 추가", "Add to group", "添加到分组"],
  ["새 그룹 만들기", "Make a new group", "新建分组"],
  ["새 그룹", "New group", "新分组"],
  ["그룹 없애기", "Remove group", "删除分组"],
  ["확인할 답", "Answers to check", "待查看的回答"],
  ["확인할 답이 있는 터미널로 차례로 이동", "Go to the next terminal with an answer to check", "依次前往有待查看回答的终端"],
  ["확인할 답이 없어요", "No answers to check", "没有待查看的回答"],
  ["3일간 안 쓴 세션 정리", "Clean up sessions idle 3 days", "清理三天未用的会话"],
  ["3일 넘게 안 쓴 터미널을 휴지통으로 옮겨요", "Moves terminals unused for over 3 days to the trash", "将三天以上未用的终端移到回收站"],
  ["3일 넘게 안 쓴 터미널이 없어요", "No terminals unused for over 3 days", "没有三天以上未用的终端"],
  ["3일 넘게 안 쓴 터미널 ", "Move ", "将三天以上未用的 "],
  ["개를 휴지통으로 옮길까요?", " terminals unused for over a week to the trash?", " 个终端移到回收站？"],
  ["휴지통으로 옮기면 실행 중인 프로그램이 종료돼요. 출력 기록은 휴지통에 남아요.", "Moving to the trash stops the running program. Its output stays in the trash.", "移到回收站会结束正在运行的程序，输出记录保留在回收站中。"],
  ["휴지통으로 옮기기", "Move to trash", "移到回收站"],
  ["마지막 사용", "Last used", "最后使用"],
  ["프로젝트·터미널 찾기", "Find a project or terminal", "查找项目或终端"],
  ["그룹이 생겼어요", "Group created", "已创建分组"],
  ["이전 대화 요약", "Earlier conversation summary", "之前的对话摘要"],
  ["펼치기", "expand", "展开"],
  ["전체 보기", "Show all", "查看全部"],
  ["더 보기", "Show more", "显示更多"],
  ["접기", "Show less", "收起"],
  ["복사", "Copy", "复制"],
  ["답 복사", "Copy answer", "复制回答"],
  ["작업 자세히 보기", "Show the work", "查看工作详情"],
  ["추가 세부 정보가 없어요", "No further details", "没有更多详情"],
  ["파일 {n}개 편집", "Files edited: {n}", "编辑了 {n} 个文件"],
  ["생각", "Thinking", "思考"],
  ["생각 {n}번", "Thought {n} times", "思考了 {n} 次"],
  ["결과", "Result", "结果"],
  ["결과 (실패)", "Result (failed)", "结果（失败）"],
  ["아직 결과가 없어요", "No result yet", "还没有结果"],
  ["전체 내용을 불러오는 중…", "Loading everything…", "正在加载全部内容…"],
  ["전체 내용을 불러오지 못했어요 · 다시 열어 보세요", "Could not load everything · open it again", "无法加载全部内容 · 请重新打开"],
  ["너무 길어서 앞부분만 보여요", "Too long; showing the start", "内容太长，只显示开头"],
  ["자", " characters", " 个字符"],
  ["명령 {n}개 실행", "Commands run: {n}", "运行了 {n} 条命令"],
  ["파일 {n}개 읽음", "Files read: {n}", "读取了 {n} 个文件"],
  ["{n}회 검색", "Searches: {n}", "搜索了 {n} 次"],
  ["기타 도구 {n}개", "Other tools: {n}", "其他工具 {n} 个"],
  ["채팅", "Chat", "聊天"],
  ["어떤 화면으로 시작할까요?", "How do you want to start?", "想用哪种界面开始？"],
  ["채팅 화면", "Chat view", "聊天界面"],
  ["메시지를 써서 Claude나 Codex에게 일을 맡겨요. 답변도 대화로 보여요.", "Write a message to give Claude or Codex a task. Answers appear as a conversation.", "发消息把任务交给 Claude 或 Codex，回答也以对话形式显示。"],
  ["터미널 화면", "Terminal view", "终端界面"],
  ["셸을 열고 명령어를 직접 입력해요. claude, codex도 여기서 실행해요.", "Open a shell and type commands yourself. Run claude or codex here too.", "打开 Shell，自己输入命令。claude、codex 也在这里运行。"],
  ["나중에 위쪽의 ‘터미널 / 채팅’ 버튼으로 언제든 바꿀 수 있어요.", "You can switch any time with the Terminal / Chat buttons at the top.", "之后可随时用顶部的“终端 / 聊天”按钮切换。"],
  ["보기 방식", "View", "查看方式"],
  ["채팅으로 보기", "Show as chat", "以聊天查看"],
  ["터미널로 보기", "Show terminal", "查看终端"],
  ["채팅으로 시작하고 봐요", "Start and view as chats", "以聊天方式开始和查看"],
  ["터미널로 시작하고 봐요", "Start and view as terminals", "以终端方式开始和查看"],
  ["새 채팅", "New chat", "新建聊天"],
  ["프로젝트 없이 새 채팅", "New chat without a project", "新建无项目聊天"],
  ["에 새 채팅 추가", ": add a chat", "：添加聊天"],
  ["이 패널에 새 채팅 추가", "Add a chat to this panel", "在此面板添加聊天"],
  ["⌘/Ctrl T 새 채팅", "⌘/Ctrl T New chat", "⌘/Ctrl T 新建聊天"],
  ["무엇을 할까요?", "What should we work on?", "要做什么？"],
  ["AI 고르기", "Choose an AI", "选择 AI"],
  ["첫 메시지를 써 주세요", "Write your first message", "输入第一条消息"],
  ["다른 폴더 고르기…", "Choose another folder…", "选择其他文件夹…"],
  ["다시 확인", "Check again", "重新检查"],
  ["{ai}가 설치되어 있지 않아요.", "{ai} is not installed.", "未安装 {ai}。"],
  ["설정에서 {ai}를 숨겨 두었어요.", "{ai} is hidden in settings.", "已在设置中隐藏 {ai}。"],
  ["{ai} 준비 중…", "Getting {ai} ready…", "正在准备 {ai}…"],
  ["터미널에서 답하면 이어서 보낼게요", "Will be sent after you answer in the terminal", "在终端回答后会继续发送"],
  ["{ai}가 이 폴더를 믿어도 되는지 묻고 있어요. 터미널에서 답해 주세요.", "{ai} asks whether to trust this folder. Answer in the terminal.", "{ai} 询问是否信任此文件夹。请在终端中回答。"],
  ["{ai}에 로그인해야 해요. 터미널에서 로그인해 주세요.", "Sign in to {ai} in the terminal.", "需要登录 {ai}。请在终端中登录。"],
  ["{ai}가 업데이트할지 묻고 있어요. 터미널에서 답해 주세요.", "{ai} asks about an update. Answer in the terminal.", "{ai} 询问是否更新。请在终端中回答。"],
  ["{ai}가 시작하기 전에 묻고 있어요. 터미널에서 답해 주세요.", "{ai} has a question before it starts. Answer in the terminal.", "{ai} 在启动前有问题。请在终端中回答。"],
  ["첫 메시지를 보내고 나면 이어서 보낼 수 있어요.", "You can send more once the first message is delivered.", "第一条消息送达后即可继续发送。"],
  ["작업 폴더를 찾을 수 없어요. 다른 폴더를 골라 주세요.", "The folder was not found. Choose another one.", "找不到工作文件夹。请选择其他文件夹。"],
  ["터미널을 열지 못했어요.", "Could not open a terminal.", "无法打开终端。"],
  ["터미널이 닫혀서 시작하지 못했어요.", "The terminal was closed before the chat started.", "终端已关闭，未能开始。"],
  ["{ai}가 켜지지 않았어요. 터미널에서 이유를 볼 수 있어요.", "{ai} did not start. The terminal shows why.", "{ai} 未能启动。可在终端查看原因。"],
  ["{ai}가 시작하다가 꺼졌어요. 터미널에서 이유를 볼 수 있어요.", "{ai} closed while starting. The terminal shows why.", "{ai} 在启动时退出。可在终端查看原因。"],
  ["{ai}가 너무 오래 준비되지 않아서 보내지 않았어요.", "{ai} took too long to get ready, so nothing was sent.", "{ai} 准备时间过长，未发送。"],
  ["앱이 다시 켜져서 보내지 않았어요.", "The app restarted, so it was not sent.", "应用已重启，未发送。"],
  ["메시지가 갔는지 확인하지 못했어요. 터미널에서 확인해 주세요.", "Could not confirm whether the message arrived. Check the terminal.", "无法确认消息是否送达。请在终端中检查。"],
  ["새 채팅을 시작하지 못했어요.", "Could not start the chat.", "未能开始聊天。"],
  ["쓴 글은 새 채팅 화면에 있어요.", "Your text is on the new chat screen.", "你写的内容在新建聊天页面。"],
  ["다른 터미널을 여는 중이에요. 잠시 뒤 다시 보내 주세요.", "Another terminal is opening. Send again shortly.", "正在打开另一个终端。请稍后再发送。"],
  ["대화를 불러오는 중…", "Loading the conversation…", "正在加载对话…"],
  ["이전 대화 더 보기", "Show earlier messages", "查看更早的对话"],
  ["이전 대화를 불러오는 중…", "Loading earlier messages…", "正在加载更早的对话…"],
  ["이전 대화를 불러오지 못했어요 · 다시 시도", "Could not load earlier messages · Try again", "未能加载更早的对话 · 重试"],
  ["대화 시작", "Start of the conversation", "对话开始"],
  ["여기서 새 대화를 시작했어요", "A new conversation started here", "从这里开始了新对话"],
  ["아직 대화가 없어요. 아래에 첫 요청을 써 보세요.", "No conversation yet. Write your first request below.", "还没有对话。请在下方写下第一个请求。"],
  ["이 터미널의 대화 기록을 아직 찾지 못했어요.", "This terminal's conversation log was not found yet.", "尚未找到此终端的对话记录。"],
  ["도구", "Tools", "工具"],
  ["개", " ", "个"],
  ["작업 중", "Working", "工作中"],
  ["AI에게 보낼 메시지", "Message to the AI", "发送给 AI 的消息"],
  ["AI에게 보낼 메시지 · / 명령·스킬 · Enter로 보내기, Shift+Enter 줄바꿈", "Message to the AI · / commands and skills · Enter to send, Shift+Enter for a new line", "发送给 AI 的消息 · / 命令和技能 · Enter 发送，Shift+Enter 换行"],
  ["작업을 멈추고 보내는 중…", "Stopping the work and sending…", "正在停止工作并发送…"],
  ["작업을 멈추고 보냈어요", "Stopped the work and sent", "已停止工作并发送"],
  ["작업 중에 넣었어요 · AI가 틈이 나면 읽어요", "Sent while working · the AI reads it at its next pause", "已在工作中发送 · AI 会在下一个间隙读取"],
  ["멈추고 보내기", "Stop and send", "停止并发送"],
  ["지금 하던 작업을 멈추고 바로 보내요", "Stops the current work and sends right away", "停止当前工作并立即发送"],
  ["작업을 멈췄어요.", "The work was stopped.", "工作已停止。"],
  ["명령과 스킬", "Commands and skills", "命令和技能"],
  ["맞는 명령이나 스킬이 없어요", "No matching command or skill", "没有匹配的命令或技能"],
  ["기본 명령", "Built-in", "内置命令"],
  ["스킬", "Skill", "技能"],
  ["플러그인", "Plugin", "插件"],
  ["내 명령", "My command", "我的命令"],
  ["프로젝트 명령", "Project command", "项目命令"],
  ["보내기", "Send", "发送"],
  ["보내는 중…", "Sending…", "正在发送…"],
  ["보냈어요", "Sent", "已发送"],
  ["보내지 못했어요", "Not sent", "未能发送"],
  ["지우기", "Remove", "删除"],
  ["취소", "Cancel", "取消"],
  ["앞 작업이 끝나면 보낼게요", "Sends when the current work finishes", "当前工作结束后发送"],
  ["터미널 입력창에 쓰던 글이 있어서 기다려요", "Waiting: the terminal input has unsent text", "等待中：终端输入框中有未发送的文字"],
  ["터미널의 질문에 먼저 답해 주세요", "Answer the question in the terminal first", "请先回答终端中的问题"],
  ["터미널 상태를 확인하는 중이에요", "Checking the terminal", "正在确认终端状态"],
  ["보낼 차례를 기다려요", "Waiting to send", "等待发送"],
  ["AI가 터미널에서 답을 기다려요. 터미널에서 답해 주세요.", "The AI is waiting for an answer in the terminal. Answer it there.", "AI 正在终端中等待回答。请在终端中回答。"],
  ["AI 세션이 바뀌어서 보내지 않았어요.", "The AI session changed, so it was not sent.", "AI 会话已变更，未发送。"],
  ["터미널을 확인해 주세요.", "Check the terminal.", "请检查终端。"],
  ["메시지가 너무 길어요. 60000자 이하로 나눠 보내 주세요.", "The message is too long. Send it in parts of 60000 characters or fewer.", "消息过长。请分成 60000 字以内发送。"],
  ["이 터미널의 AI를 아직 확인하지 못했어요. 잠시 뒤 다시 보내 주세요.", "The AI in this terminal is not confirmed yet. Send again shortly.", "尚未确认此终端中的 AI。请稍后再发送。"],
  ["보낼 메시지가 너무 많이 쌓였어요.", "Too many messages are waiting.", "等待发送的消息过多。"],
  ['로컬 작업 공간', 'Local workspace', '本地工作区'],
  ['만드는 일에, 집중하세요', 'Focus on what you build', '专注于创造'],
  ['터미널에서 실행하고, 옆에서 이해하고 검토합니다.', 'Run in your terminal. Understand and review alongside.', '在终端运行，在旁理解与审查。'],
  ['새 터미널', 'New terminal', '新建终端'],
  ['사이드바 접기', 'Toggle sidebar', '切换侧边栏'],
  ['사이드바 펼치기', 'Show sidebar', '展开侧边栏'],
  ['터미널 배치', 'Terminal layout', '终端布局'],
  ['좌우 분할', 'Split horizontally', '左右分屏'],
  ['상하 분할', 'Split vertically', '上下分屏'],
  ['패널 분리 · 화면 배치', 'Separate panel · Arrange view', '分离面板 · 屏幕布局'],
  ['패널을 분리해도 같은 화면에서 함께 봅니다. 다른 패널은 테두리 색으로 구분합니다.', 'Separate panels stay together on screen. Border colors distinguish different panels.', '分离后的面板仍在同一屏幕显示，以边框颜色区分。'],
  ['함께 볼 패널', 'Panel to display alongside', '同屏显示的面板'],
  ['패널 분리', 'Separate panel', '分离面板'],
  ['같은 패널로 묶기', 'Join the same panel', '合并到同一面板'],
  ['분할 배치', 'Arrange split view', '分屏布局'],
  ['분리된 패널', 'Separate panel', '独立面板'],
  ["이 패널 함께 보기", "Show this panel alongside", "同时显示此面板"],
  ["함께 보기", "Show together", "同时显示"],
  ["함께 보기 해제", "Unpin panel", "取消固定面板"],
  ["Jev 플러그인", "Jev plugin", "Jev 插件"],
  ["API 키", "API key", "API 密钥"],
  ["키 저장", "Save key", "保存密钥"],
  ["연결 해제", "Disconnect", "断开连接"],
  ["Jev 연결됨", "Jev connected", "Jev 已连接"],
  ["Jev 연결 해제됨", "Jev disconnected", "Jev 已断开"],
  ["API 키를 저장해 연결하세요.", "Save an API key to connect.", "保存 API 密钥以连接。"],
  ["근거 준비 중…", "Preparing evidence…", "正在准备证据…"],
  ["판단 요약", "Decision summary", "判断摘要"],
  ["프로젝트", "Projects", "项目"],
  ["패널", "Panel", "面板"],
  ["끌어서 옮기기", "Drag to move", "拖动以移动"],
  ["에 터미널 추가", ": add a terminal", "：添加终端"],
  ["셸", "Shell", "Shell"],
  ["패널 추가", "Add panel", "添加面板"],
  ["독립 패널 추가", "Add independent panel", "添加独立面板"],
  ["작업 폴더별로 묶은 패널", "Panels grouped by project folder", "按项目文件夹分组的面板"],
  ["프로젝트에 속하지 않는 패널", "Panels outside projects", "不属于项目的面板"],
  ["프로젝트 없음", "No project", "无项目"],
  ["프로젝트 펼치기·접기", "Expand or collapse project", "展开或收起项目"],
  ["패널 펼치기·접기", "Expand or collapse panel", "展开或收起面板"],
  ["생성 중…", "Creating…", "正在创建…"],
  ["패널 생성 중…", "Creating panel…", "正在创建面板…"],
  ["터미널을 연결하고 있어요.", "Connecting the terminal.", "正在连接终端。"],
  ["시작 중…", "Starting…", "正在启动…"],
  ["종료 중…", "Stopping…", "正在停止…"],
  ["실행 실패", "Failed", "启动失败"],
  ["작업 중", "Working", "工作中"],
  ["입력 대기", "Waiting for input", "等待输入"],
  ["사용자 응답 대기", "Waiting for your response", "等待您的回复"],
  ["작업 상태 확인 중", "Checking activity", "正在确认工作状态"],
  ["터미널 연결에 실패했습니다.", "Could not connect to the terminal.", "无法连接终端。"],
  ["다시 연결", "Reconnect", "重新连接"],
  ["선택한 패널", "Selected panel", "所选面板"],
  ["이 패널의 터미널", "Terminals in this panel", "此面板中的终端"],
  ["자동 분석", "Auto analysis", "自动分析"],
  ["자동 분석 켜짐", "Automatic analysis on", "自动分析已开启"],
  ["자동 분석 꺼짐", "Automatic analysis off", "自动分析已关闭"],
  ["분석 기록", "Analysis history", "分析记录"],
  ["이해와 검토 내용", "Understanding and review", "理解与审查内容"],
  ["다시 분석", "Analyze again", "重新分析"],
  ["요청한 일", "Your request", "您的请求"],
  ["실제로 한 일", "Reported work", "实际完成的工作"],
  ["현재 결론", "Current conclusion", "当前结论"],
  ["판단 이유", "Reasons for this judgment", "判断依据"],
  ["판단 전에 알아둘 점", "What could affect this decision", "判断前需要了解的事项"],
  ["권하는 다음 행동", "Recommended next action", "建议的下一步"],
  ["여기서 마쳐도 돼요", "You can finish here", "可以到此结束"],
  ["선택지 비교", "Compare alternatives", "比较选项"],
  ["이 선택이 나은 조건", "When this option is preferable", "此选项更合适的条件"],
  ["다음 결정을 위한 요약", "Summary for your next decision", "辅助下一步决策的摘要"],
  ["판단의 근거 기록", "Evidence behind the judgment", "判断的依据记录"],
  ["판단 요약을 확인하지 못해 작업 기록을 표시합니다.", "The decision summary could not be validated. Showing the work record.", "无法验证决策摘要，显示工作记录。"],
  ["왜 이렇게 바꿨나요?", "Why was it changed?", "为什么这样修改？"],
  ["아직 분석할 작업이 없어요.", "No work to analyze yet.", "还没有可分析的工作。"],
  ["이 터미널에서 AI와 작업하면 요청과 결과를 분석해 이곳에 표시합니다.", "Work with AI in this terminal to see an analysis of your request and its result here.", "在此终端中与 AI 工作后，将在这里显示请求与结果的分析。"],
  ["아직 이전 분석 기록이 없어요.", "No earlier analysis yet.", "还没有以前的分析记录。"],
  ["업데이트", "Updates", "更新"],
  ["업데이트 있음", "Update available", "有可用更新"],
  ["새 버전 ", "New version ", "新版本 "],
  ["실행 중 ", "Running ", "运行版本 "],
  [" · 최신 ", " · Latest ", " · 最新版本 "],
  ["업데이트 대상 설치 버전: ", "Installed version to update: ", "待更新的安装版本："],
  ["확인 전", "Not checked", "尚未检查"],
  ["확인 불가", "Unavailable", "无法确认"],
  ["업데이트 확인 전", "Updates not checked", "尚未检查更新"],
  ["업데이트 확인 중…", "Checking for updates…", "正在检查更新…"],
  ["최신 버전입니다.", "You are up to date.", "已是最新版本。"],
  ["업데이트 다운로드 중…", "Downloading update…", "正在下载更新…"],
  ["업데이트 설치 준비 완료", "Update ready to install", "更新已准备好安装"],
  ["업데이트 설치 중…", "Installing update…", "正在安装更新…"],
  ["업데이트를 확인하지 못했습니다.", "Could not check for updates.", "无法检查更新。"],
  ["수동 업데이트가 필요합니다.", "A manual update is required.", "需要手动更新。"],
  ["앱 시작 시와 15분마다 새 버전을 자동으로 확인합니다.", "Checks for new versions at startup and every 15 minutes.", "启动时及每15分钟自动检查新版本。"],
  ["마지막 확인: ", "Last checked: ", "上次检查："],
  ["업데이트 확인", "Check for updates", "检查更新"],
  ["업데이트 설치", "Install update", "安装更新"],
  ["설치 파일 열기", "Open installer", "打开安装程序"],
  ["설치 파일 받기", "Download installer", "下载安装程序"],
  ["버전 안내 보기", "View release details", "查看版本说明"],
  ["이번 버전의 변경 사항", "What's new in this version", "此版本的更改"],
  ["업데이트 다운로드", "Update download", "下载更新"],
  ["작업 중에도 의미 있는 결과가 수집되면 분석합니다. 근거가 부족하면 기다리고, 같은 결과는 다시 분석하지 않습니다. 결과가 나오기 전에는 분석중 상태만 표시합니다. 고정 사용량 상한은 없으며 자동 이해·검토를 끄면 추가 호출을 멈춥니다.", "Meaningful results can be analyzed during work. Analysis waits for sufficient evidence and does not repeat unchanged results. Only the analysis status is shown until results are available. There is no fixed cumulative usage cap; turn automatic review off to stop further calls.", "工作中收集到有意义的结果时也会分析。证据不足时等待，不重复分析相同结果。结果出来前仅显示分析状态。不设累计用量上限；关闭自动审查可停止后续调用。"],
  ["작업 관찰 중", "Observing work", "正在观察工作"],
  ["분석 사용 한도 대기", "Waiting for analysis capacity", "等待分析额度恢复"],
  ["다시 시도까지", "Retry in", "重试倒计时"],
  ["분석 대기", "Waiting for analysis", "等待分析"],
  ["분석이 평소보다 오래 걸리고 있어요. 완료되면 표시할게요.", "Analysis is taking longer than usual. Results will appear when ready.", "分析时间较长，完成后将显示结果。"],
  ["중단 시점까지 확인된 내용", "Observed before interruption", "中断前已记录的内容"],
  ["현재까지 확인된 내용", "Observed so far", "目前已记录的内容"],
  ["구체적인 작업 결과를 기다리고 있어요.", "Waiting for concrete work results.", "等待具体工作结果。"],
  ["일부 요구사항이 남아 있어요", "Some requirements remain", "部分要求尚未完成"],
  ["현재까지의 작업을 설명합니다", "Explaining work so far", "说明目前的工作"],
  ["중단됨 · 수행 기록", "Interrupted · execution record", "已中断 · 执行记录"],
  ["작업 진행 중 · 현재까지 분석", "Work in progress · interim analysis", "工作进行中 · 阶段分析"],
  ["근거 수집 대기", "Waiting for evidence", "等待证据"],
  ["근거가 확보되면 분석합니다", "Analysis starts when evidence arrives", "收到证据后开始分析"],
  ["확인된 근거", "Recorded evidence", "已记录的证据"],
  ["완료 판단에 필요한 확인", "Checks needed to judge completion", "判断完成所需的确认"],
  ["왜 바꿨나요?", "Why was it changed?", "为什么修改？"],
  ["어떻게 동작하나요?", "How does it work?", "如何工作？"],
  ["요청과 분석 기록", "Request and analysis history", "请求与分析记录"],
  ["이전 요청의 요구사항이 변경됐어요. 이후 결과는 새 요청을 기준으로 분석합니다.", "Requirements changed. Subsequent results are assessed against the new request.", "要求已更改，后续结果将按新请求分析。"],
  ["휴지통 전체 삭제", "Empty trash", "清空回收站"],
  ["휴지통을 비울까요?", "Empty the trash?", "清空回收站？"],
  ["전체 영구 삭제", "Permanently delete all", "永久删除全部"],
  ["터미널 세션이 바뀌어 삭제하지 않았습니다.", "The terminal session changed, so it was not deleted.", "终端会话已更改，未执行删除。"],
  ["휴지통의 인스턴스 ", "Permanently delete all ", "永久删除回收站中的全部 "],
  ["개를 모두 영구 삭제합니다. 실행 중인 프로그램도 종료되며 복구할 수 없습니다.", " instances in the trash. Running programs will stop. This cannot be undone.", " 个会话。运行中的程序也将终止，且无法恢复。"],
  ["삭제 중 ", "Deleting ", "正在删除 "],
  ["개 삭제했습니다. ", " deleted. ", " 个已删除。"],
  ["개는 삭제하지 못해 휴지통에 남겨두었습니다.", " could not be deleted and remain in the trash.", " 个删除失败，仍保留在回收站中。"],
  ["개를 영구 삭제했습니다.", " permanently deleted.", " 个已永久删除。"],
  ["터미널 추가", "Add terminal", "添加终端"],
  ["이 패널에 터미널 추가", "Add terminal to this panel", "在此面板添加终端"],
  ["독립 패널 만들기", "Create independent panel", "创建独立面板"],
  ["같은 패널의 터미널은 자동으로 연결됩니다.", "Terminals in the same panel are connected automatically.", "同一面板的终端自动连接。"],
  ["whitebox list-panels · whitebox send · whitebox read-screen으로 현재 패널을 제어할 수 있습니다.", "Control this panel with whitebox list-panels, whitebox send, and whitebox read-screen.", "使用 whitebox list-panels、whitebox send 和 whitebox read-screen 控制当前面板。"],
  ["터미널을 다른 패널로 옮기면 연결 목록도 함께 바뀝니다.", "Moving a terminal to another panel updates its connections.", "将终端移动到另一面板时，连接列表随之更新。"],
  ["권한·질문 팝업", "Permission and question popups", "权限与问题弹窗"],
  ["오른쪽 아래 응답 창", "Bottom-right response window", "右下角响应窗口"],
  ["AI가 권한이나 답변을 요청하면 다른 창 위에서도 바로 확인하고 응답할 수 있는 작은 창을 표시합니다.", "Show a small window above other apps when AI needs permission or an answer.", "当 AI 请求权限或回答时，在其他窗口上方显示可直接响应的小窗口。"],
  ["같은 패널의 터미널끼리 작업 요청과 응답을 연결합니다.", "Connect requests and replies between terminals in this panel.", "连接同一面板内终端的请求和回复。"],
  ["협업 연결됨", "Collaboration connected", "协作已连接"],
  ["자동 연결 대기", "Waiting to connect", "等待自动连接"],
  ["AI 실행 대기", "Waiting for AI", "等待 AI 启动"],
  ["독립 패널", "Independent panels", "独立面板"],
  ["터미널을 끌어 패널에 넣거나 새 패널로 꺼내세요. 숨겨진 터미널도 계속 실행됩니다.", "Drag terminals into panels or out into a new panel. Hidden terminals keep running.", "拖动终端以加入面板或移出到新面板。隐藏的终端仍会继续运行。"],
  ["실행 중인 작업과 터미널 기록은 그대로 유지됩니다.", "Running tasks and terminal history are preserved.", "运行中的任务和终端记录保持不变。"],
  ["현재 패널에 터미널 추가", "Add terminal to current panel", "在当前面板添加终端"],
  ["터미널 패널", "Terminal panels", "终端面板"],
  ["터미널 이동", "Move terminal", "移动终端"],
  ["대상 패널", "Destination panel", "目标面板"],
  ["새 패널로 분리", "Detach into new panel", "移至新面板"],
  ["새 패널", "New panel", "新建面板"],
  ["패널 ", "Panel ", "面板 "],
  ["백그라운드 실행", "Running in background", "后台运行"],
  ["보고 있음", "Visible", "正在查看"],
  ["여기로 끌어 분리", "Drop here to detach", "拖到此处移出"],
  ["왼쪽에 배치", "Place on the left", "放在左侧"],
  ["오른쪽에 배치", "Place on the right", "放在右侧"],
  ["위에 배치", "Place above", "放在上方"],
  ["아래에 배치", "Place below", "放在下方"],
  ["오른쪽", "Right", "右侧"],
  ["왼쪽", "Left", "左侧"],
  ["배치", "Position", "位置"],
  ["답변은 요청 취지에 맞아요", "The response addresses your request", "回答符合请求意图"],
  ["요청 충족 여부", "Request fulfillment", "请求满足情况"],
  ["실행 기록", "Execution records", "执行记录"],
  ["내용 정확성", "Content accuracy", "内容准确性"],
  ["기록에서 확인한 범위", "What the records support", "记录支持的范围"],
  ["결과 수신", "Result received", "已收到结果"],
  ["오류 보고", "Error reported", "已报告错误"],
  ["호출 기록", "Call recorded", "已记录调用"],
  ["이 분석에 제공된 도구 기록이 없어요. 미실행을 뜻하지는 않아요.", "No tool records were supplied to this review. This does not mean no tools ran.", "本次审查未提供工具记录，并不表示未执行工具。"],
  ["결과 수신은 작업 성공이나 내용의 정확성을 보장하지 않아요.", "Receiving a result does not guarantee success or factual accuracy.", "收到结果不保证任务成功或内容准确。"],
  ["일부 실행 기록은 길이 제한으로 생략됐어요.", "Some execution records were omitted due to the length limit.", "部分执行记录因长度限制被省略。"],
  ["제공된 기록만 비교했어요. 원문이나 실제 동작을 별도로 검증하지 않았어요.", "Only the supplied records were compared. Original sources and actual behavior were not independently verified.", "仅比较了所提供的记录，未独立验证原文或实际行为。"],
  ["외부 원문 대조·독립 실행 검증은 하지 않았어요.", "No independent source check or execution test was performed.", "未进行独立原文核对或执行测试。"],
  ["0 토큰 · 호출 없음", "0 tokens · no call", "0 令牌 · 未调用"],
  ["AI 분석 없이 기록", "Recorded without AI analysis", "仅记录，未进行 AI 分析"],
  ["상세 분석", "Detailed analysis", "详细分析"],
  ["추가 토큰 사용", "Uses additional tokens", "使用额外令牌"],
  ["추가 토큰을 사용해 이 요청을 자세히 분석합니다.", "Analyze this request in detail using additional tokens.", "使用额外令牌详细分析此请求。"],
  ["인사·감사는 AI 호출 없이 기록합니다. 작업은 짧게 검토하고, 상세 분석은 요청할 때만 실행합니다.", "Greetings and thanks are recorded without an AI call. Tasks get a brief review; detailed analysis runs only on request.", "问候和感谢仅记录，不调用 AI。任务进行简短审查，详细分析仅在请求时运行。"],
  ["요청·답변과 수집된 변경 기록을 비교합니다. 실제 동작을 보장하는 테스트는 아닙니다.", "Compares requests, responses and collected change records. This is not a test that guarantees actual behavior.", "比较请求、回答和收集到的变更记录。这不是确保实际行为的测试。"],
  ["AI 답변 중", "AI is responding", "AI 正在回答"],
  ["협업 기록", "Collaboration history", "协作记录"],
  ["아직 협업 기록이 없습니다.", "No collaboration history yet.", "暂无协作记录。"],
  ["새 터미널 열림", "New terminal opened", "已打开新终端"],
  ["터미널 협업", "Terminal collaboration", "终端协作"],
  ["같은 작업 공간의 터미널끼리 작업 요청과 응답을 연결합니다.", "Send tasks and collect replies between terminals in this workspace.", "连接同一工作区内终端的任务请求和回复。"],
  ["이 터미널의 AI가 같은 작업 공간의 다른 터미널에 요청하고 답변을 받아올 수 있게 연결합니다.", "Connect this AI to request work from other terminals in the same workspace and collect their replies.", "连接此 AI，以向同一工作区中的其他终端请求任务并获取回复。"],
  ["Claude 또는 Codex를 실행한 뒤 입력창을 비워 주세요. 아래 버튼은 현재 AI에게 협업 방법을 한 번 전달합니다.", "Run Claude or Codex and clear the input. The button below sends collaboration instructions to the current AI.", "运行 Claude 或 Codex 并清空输入框。下方按钮将协作说明发送给当前 AI。"],
  ["이 터미널 연결", "Connect this terminal", "连接此终端"],
  ["이 터미널은 연결되어 있습니다.", "This terminal is connected.", "此终端已连接。"],
  ["협업 연결 확인 필요", "Check collaboration connection", "请检查协作连接"],
  ["전달 대기", "Queued", "等待发送"],
  ["전달 중", "Sending", "正在发送"],
  ["상대 답변 대기", "Waiting for peer reply", "等待对方回复"],
  ["응답 도착", "Reply received", "已收到回复"],
  ["전달 실패", "Delivery failed", "发送失败"],
  ["확인 필요", "Needs attention", "需要检查"],

  ["이 요청의 분석 기록", "Analyses of this request", "此请求的分析记录"],
  ["분석 ", "Analysis ", "分析 "],
  ["내가 보낸 요청", "Your submitted request", "您提交的请求"],
  ["AI 설명은 요청과 맞아요", "The AI’s report matches your request", "AI 的说明符合您的请求"],
  ["이번 요청 검토 완료", "Review of this request complete", "本次请求审查完成"],
  ["이번 요청", "This request", "本次请求"],
  ["이전 요청", "Previous request", "上次请求"],
  ["무엇이 달라졌나요?", "What changed?", "有什么变化？"],
  ["어디까지 확인됐나요?", "What has been checked?", "确认了哪些内容？"],
  ["아직 확인할 것", "Still to check", "仍需确认"],
  ["자세히 이해하기", "Understand the details", "了解详情"],
  ["어떻게 동작하나요?", "How does it work?", "如何运作？"],
  ["다른 곳에도 영향이 있나요?", "Does it affect anything else?", "是否影响其他部分？"],
  ["실제 동작은 아직 확인하지 못했어요.", "The actual behavior has not been checked yet.", "尚未确认实际运行情况。"],
  ["이 기록만으로 다른 곳의 영향까지 확인할 수 없어요.", "These records do not establish the impact elsewhere.", "仅凭这些记录无法确认其他部分的影响。"],
  ["AI의 답변 기록을 바탕으로 설명합니다. Whitebox가 코드나 실제 동작을 직접 검사한 결과는 아닙니다.", "This explanation is based on the AI response. Whitebox has not directly inspected the code or tested its behavior.", "此说明基于 AI 的回答记录。Whitebox 未直接检查代码或测试实际行为。"],
  ["요청 한 번이 작업 하나예요. 작은 문구 수정도 따로 남습니다.", "One submitted request is one task, even a small text edit.", "一次提交的请求就是一个任务，小的文字修改也会单独记录。"],
  ["확인할 내용으로 다음 요청 준비", "Prepare a follow-up request", "准备后续确认请求"],
  ["다음 요청 준비", "Prepare next request", "准备下一条请求"],
  ["내용을 확인하고 복사해 터미널에 붙여 넣으세요. 자동으로 전송하지 않습니다.", "Review and copy this text, then paste it into your terminal. It will not be sent automatically.", "检查并复制内容后粘贴到终端，不会自动发送。"],
  ["요청 내용", "Request text", "请求内容"],
  ["요청 복사", "Copy request", "复制请求"],
  ["닫기", "Close", "关闭"],
  ["복사했어요. 원하는 터미널에 붙여 넣고 보내세요.", "Copied. Paste it into the terminal you want and send it.", "已复制，请粘贴到所需终端并发送。"],
  ["복사하지 못했어요. 내용을 선택해 직접 복사해 주세요.", "Could not copy. Select the text and copy it manually.", "复制失败，请选择文本并手动复制。"],
  ["터미널 작업 토큰을 제외한 Whitebox 이해·검토 생성 토큰입니다.", "Tokens used to generate Whitebox's review only, excluding terminal task usage.", "仅包含生成 Whitebox 理解与审查所用的令牌，不包括终端任务用量。"],
  ["토큰", "tokens", "令牌"],
  ["토큰 미제공", "Tokens unavailable", "令牌数据缺失"],
  ["입력", "Input", "输入"],
  ["출력", "Output", "输出"],
  ["캐시 읽기", "Cache read", "缓存读取"],
  ["캐시 쓰기", "Cache write", "缓存写入"],
  ["이 분석 호출의 전체 사용량입니다. 여러 요청을 함께 분석한 경우 같은 사용량이 표시됩니다.", "Total usage for this analysis call. Requests analyzed together show the same usage.", "本次分析调用的总用量。同时分析的多个请求显示相同用量。"],
  ["이 분석의 토큰 사용량이 기록되지 않았습니다.", "Token usage was not recorded for this analysis.", "此次分析未记录令牌用量。"],
  ["주간 한도", "Weekly limit", "每周额度"],
  ["5시간 한도", "5-hour limit", "5 小时额度"],
  ["단기 한도", "Short-term limit", "短期额度"],
  ["장기 한도", "Long-term limit", "长期额度"],
  ["<div class=\"wb-review-empty wb-review-complete\"><h2>검토를 마쳤습니다.</h2><p>현재 대화에서 비교할 작업 요청을 찾지 못했습니다. 새 작업을 요청하면 답변이 끝난 뒤 이곳에 검토 결과를 표시합니다.</p></div>", "<div class=\"wb-review-empty wb-review-complete\"><h2>Review complete.</h2><p>No task request to compare was found in this conversation. Send a new task and its review will appear here after the answer finishes.</p></div>", "<div class=\"wb-review-empty wb-review-complete\"><h2>审查已完成。</h2><p>当前对话中未找到可比较的任务请求。发送新任务，回答结束后将在此显示审查结果。</p></div>"],
  [" 계정 전체 · ", " account total · ", " 账户累计 · "],
  ["이번 분석의 소모율이 아닌 계정 누적 사용률입니다.", "Cumulative account usage, not the cost of this analysis.", "这是账户累计使用率，而非本次分析的消耗。"],
  ["답변 완료 다시 확인", "Check answer completion again", "再次检查回答是否完成"],
  ["같은 AI 세션의 실제 완료 기록을 확인하고 있습니다.", "Checking completion events from this AI session.", "正在检查此 AI 会话的实际完成记录。"],
  ["터미널의 답변 완료 표시를 확인하고 있습니다.", "Checking the terminal for an answer completion signal.", "正在检查终端中的回答完成信号。"],
  ["보관된 이해·검토 결과입니다. 새 분석은 다음 답변이 끝난 뒤 시작됩니다.", "Saved review results. A new analysis starts after the next answer is complete.", "这是保存的理解与审查结果。下一次回答完成后才会开始新分析。"],
  ["원래 실행 세션에 연결할 수 없습니다. 새 셸로 대체하지 않습니다.", "The original live session is unavailable. It will not be replaced by a new shell.", "无法连接原来的运行会话，不会用新 shell 替代。"],
  ["세션 연결 불가", "Session unavailable", "无法连接会话"],
  [" 세션 복구", " · Restore session", " · 恢复会话"],
  ["일반 셸", "Shell", "普通 shell"],
  ["AI 답변 완료를 기다리는 중", "Waiting for the AI to finish", "等待 AI 完成回答"],
  ["새 요청을 기다리는 중", "Waiting for a new request", "等待新请求"],
  ["답변 완료 · 분석 대기", "Answer complete · analysis queued", "回答完成 · 等待分析"],
  ["터미널에서 새 요청을 보내고 AI의 답변 완료 표시를 확인했을 때 이해·검토를 시작합니다. 답변 중이거나 승인을 기다릴 때는 분석하지 않습니다. 완료 표시를 확인할 수 없으면 대기합니다. 기존 대화는 다시 검토 버튼으로 확인할 수 있습니다. 선택한 모델의 계정 사용량이 발생하며, 터미널별로 따로 분석합니다.", "Review starts after you submit a new request and the terminal shows that the AI has finished answering. It does not analyze while the AI is answering or awaiting approval. If completion cannot be confirmed, it keeps waiting. Use Review again for existing conversations. Analysis uses the selected model's account allowance and stays separate for each terminal.", "提交新请求并确认终端显示 AI 回答已完成后，才开始审查。回答中或等待批准时不分析。无法确认完成时保持等待。已有对话可使用重新审查按钮。分析会使用所选模型的账户额度，各终端独立分析。"],
  [
    "인스턴스",
    "Instances",
    "独立会话"
  ],
  [
    "작업 폴더 추가",
    "Add workspace folder",
    "添加工作目录"
  ],
  [
    "폴더 추가",
    "Add folder",
    "添加目录"
  ],
  [
    "작업 폴더",
    "Workspace folders",
    "工作目录"
  ],
  [
    "새 터미널 인스턴스",
    "New terminal instance",
    "新建终端会话"
  ],
  [
    "프로젝트 없는 새 인스턴스",
    "New independent instance",
    "新建独立会话"
  ],
  [
    "프로젝트에 속하지 않은 인스턴스",
    "Instances outside projects",
    "不属于项目的会话"
  ],
  [
    "설정 · 단축키",
    "Settings · Shortcuts",
    "设置 · 快捷键"
  ],
  [
    "오른쪽으로 터미널 분할",
    "Split terminal right",
    "向右拆分终端"
  ],
  [
    "아래로 터미널 분할",
    "Split terminal down",
    "向下拆分终端"
  ],
  [
    "오른쪽 분할",
    "Split right",
    "向右拆分"
  ],
  [
    "아래로 분할",
    "Split down",
    "向下拆分"
  ],
  [
    "아래 분할",
    "Split down",
    "向下拆分"
  ],
  [
    "선택한 터미널 넓게 보기",
    "Expand selected terminal",
    "展开所选终端"
  ],
  [
    "이해 · 검토 패널 표시",
    "Show understanding and review",
    "显示理解与审查"
  ],
  [
    "선택한 터미널 이해와 검토",
    "Understanding and review for selected terminal",
    "所选终端的理解与审查"
  ],
  [
    "이해와 검토 패널 접기",
    "Collapse review panel",
    "收起审查面板"
  ],
  [
    "이해 검토 패널 너비",
    "Review panel width",
    "审查面板宽度"
  ],
  [
    "자동 이해 · 검토",
    "Automatic understanding and review",
    "自动理解与审查"
  ],
  [
    "이해 · 검토",
    "Understand · Review",
    "理解 · 审查"
  ],
  [
    "터미널 탭 이동",
    "Switch terminal tab",
    "切换终端标签"
  ],
  [
    "터미널 탭",
    "Terminal tabs",
    "终端标签"
  ],
  [
    "새 터미널",
    "New terminal",
    "新建终端"
  ],
  [
    "터미널 작업 공간",
    "Terminal workspace",
    "终端工作区"
  ],
  [
    "터미널 연결 중",
    "Connecting terminal",
    "正在连接终端"
  ],
  [
    "분할 터미널 이동",
    "Switch split pane",
    "切换拆分窗格"
  ],
  [
    "패널 접기",
    "Collapse panel",
    "收起面板"
  ],
  [
    "현재 터미널 다시 검토",
    "Review this terminal again",
    "重新审查当前终端"
  ],
  [
    "다시 검토",
    "Review again",
    "重新审查"
  ],
  [
    "지금 검토",
    "Review now",
    "立即审查"
  ],
  [
    "Whitebox 설정",
    "Whitebox settings",
    "Whitebox 设置"
  ],
  [
    "설정 닫기",
    "Close settings",
    "关闭设置"
  ],
  [
    "언어 / Language",
    "Language",
    "语言 / Language"
  ],
  [
    "터미널 글자 크기",
    "Terminal font size",
    "终端字号"
  ],
  [
    "이해·검토용 모델",
    "Analysis model",
    "分析模型"
  ],
  [
    "분석 서비스",
    "Analysis service",
    "分析服务"
  ],
  [
    "터미널과 같은 서비스",
    "Same service as terminal",
    "与终端使用相同服务"
  ],
  [
    "Claude 모델",
    "Claude model",
    "Claude 模型"
  ],
  [
    "Codex 모델",
    "Codex model",
    "Codex 模型"
  ],
  [
    "모델 ID 직접 입력",
    "Enter model ID",
    "输入模型 ID"
  ],
  [
    "모델 ID",
    "Model ID",
    "模型 ID"
  ],
  [
    "다음 분석부터 적용됩니다. 터미널에서 작업 중인 AI의 모델은 바꾸지 않습니다. 선택한 서비스의 로그인과 모델 이용 권한이 필요합니다.",
    "Applies to the next analysis. The terminal's working model stays unchanged. Sign in to the selected service with access to the model.",
    "从下一次分析起生效。不会更改终端中工作的模型。需要登录所选服务并具有模型使用权限。"
  ],
  [
    "터미널에 실행 중인 Claude 또는 Codex를 확인하면, 새 출력과 최근 요청의 문맥을 모아 설정에서 선택한 서비스와 모델로 분석합니다. 출력이 약 8초간 잠잠해지면 분석하며, 계속 출력되는 작업은 약 90초마다 중간 내용을 확인합니다. 자동 분석 간격은 최소 45초이며 처리 대기 중에는 더 길어질 수 있습니다. 이용 중인 AI 계정의 사용량이 발생합니다. 다른 터미널의 대화는 합치지 않습니다.",
    "When Claude or Codex is running, new output and recent request context are analyzed using the selected service and model. Analysis starts after about 8 seconds of quiet, or after about 90 seconds of continuous output. Automatic runs are at least 45 seconds apart and may wait longer. This uses your AI account allowance. Each terminal is reviewed separately.",
    "检测到运行中的 Claude 或 Codex 后，使用所选服务和模型分析新输出及近期请求。输出安静约 8 秒后开始分析；持续输出时约每 90 秒分析一次。自动分析至少间隔 45 秒，排队时可能更久。分析会消耗 AI 账户额度，各终端独立审查。"
  ],
  [
    "검토는 관찰한 출력에 대한 AI 해석입니다. 코드와 테스트를 별도로 실행해 보증하지 않으며, 화면에서 사라진 내용은 확인할 수 없을 수 있습니다.",
    "Review is an AI interpretation of observed output. It does not independently run code or tests, and content no longer on screen may be unavailable.",
    "审查是 AI 对已观察输出的解读，不会独立运行代码或测试，可能无法查看已离开屏幕的内容。"
  ],
  [
    "화면 테마 전환",
    "Toggle theme",
    "切换主题"
  ],
  [
    "프로젝트를 목록에서 삭제할까요?",
    "Remove project from the list?",
    "从列表中移除此项目？"
  ],
  [
    "실제 프로젝트 폴더와 파일은 그대로 남습니다.",
    "The project folder and files will be kept.",
    "项目目录和文件将保留。"
  ],
  [
    "프로젝트 삭제",
    "Remove project",
    "移除项目"
  ],
  [
    "취소",
    "Cancel",
    "取消"
  ],
  [
    "인스턴스 휴지통",
    "Instance trash",
    "会话回收站"
  ],
  [
    "휴지통 닫기",
    "Close trash",
    "关闭回收站"
  ],
  [
    "휴지통",
    "Trash",
    "回收站"
  ],
  ['휴지통으로 옮기면 실행 중인 세션과 프로그램이 종료됩니다. 출력과 검토 기록은 남으며, 복원해도 프로그램을 다시 실행하지 않습니다.', 'Moving to trash stops the session and its programs. Output and review records remain; restoring does not restart programs.', '移入回收站会终止会话及其程序。输出和审查记录会保留；恢复时不会重新启动程序。'],
  ['종료하고 휴지통으로 이동', 'Stop and move to trash', '终止并移入回收站'],
  ["작업 모드", "Workspace mode", "工作模式"],
  ["터미널", "Terminal", "终端"],
  ["요약", "Summary", "摘要"],
  ["요약 모드", "Summary mode", "摘要模式"],
  ["요약 채팅", "Summary chat", "摘要聊天"],
  ["대화 기록", "Conversation history", "对话记录"],
  ["다음 요청", "Next request", "下一个请求"],
  ["전송", "Send", "发送"],
  ["요약을 참고해 다음 요청을 입력하세요.", "Write your next request using the summary.", "参考摘要输入下一个请求。"],
  ["이 터미널에서 AI를 먼저 실행해 주세요.", "Start an AI in this terminal first.", "请先在此终端中启动 AI。"],
  ["AI 세션이 종료되거나 바뀌었습니다. 자동 전송하지 않았습니다.", "The AI session ended or changed. Your message was not sent automatically.", "AI 会话已结束或更改，未自动发送消息。"],
  ["전송 상태를 확인하지 못했습니다. 터미널을 확인해 주세요.", "Delivery could not be confirmed. Check the terminal.", "无法确认发送状态，请检查终端。"],
  ["AI 세션이 종료되었습니다. 터미널에서 확인해 주세요.", "The AI session ended. Check the terminal.", "AI 会话已结束，请在终端中检查。"],
  ["요약하지 못했습니다. 터미널에서 원문을 확인해 주세요.", "Could not create a summary. Read the original reply in the terminal.", "无法生成摘要，请在终端中查看原始回复。"],
  ["전송 대기", "Queued", "待发送"],
  ["전송 중…", "Sending…", "正在发送…"],
  ["전송됨", "Sent", "已发送"],
  ["전송 취소", "Cancelled", "已取消"],
  ["전송 확인 필요", "Check delivery", "需确认发送状态"],
  ["내 요청", "My request", "我的请求"],
  ["터미널에서 확인", "View terminal", "在终端中查看"],
  ["수정", "Edit", "编辑"],
  ["요약을 읽고, 다음 요청을 이어가세요.", "Read the summary. Continue the conversation.", "阅读摘要，继续对话。"],
  ["같은 AI 세션에서 대화를 이어갑니다.", "Continue in the same AI session.", "在同一个 AI 会话中继续对话。"],
  ["응답이 필요합니다", "Response needed", "需要响应"],
  ["터미널에서 응답이 필요합니다.", "A response is needed in the terminal.", "需要在终端中响应。"],
  ["요약 중…", "Summarizing…", "正在生成摘要…"],
  ['그래도 전송하기', 'Send anyway', '仍然发送'],
  ['멈추기', 'Stop', '停止'],
  ['멈춤', 'Stopped', '已停止'],
  ['요청을 멈췄어요', 'Request stopped', '已停止请求'],
  ['요청을 멈췄어요.', 'Request stopped.', '已停止请求。'],
  ['요청을 멈추지 못했습니다. 터미널을 확인해 주세요.', 'Could not stop the request. Check the terminal.', '无法停止请求。请检查终端。'],
  ['터미널의 입력 상태를 확인한 뒤 다시 전송해 주세요.', 'Check the terminal input state, then try sending again.', '请检查终端输入状态后重新发送。'],
  ['다시 보내기', 'Send again', '重新发送'],
  ['＋ 이미지', '+ Image', '＋ 图片'],
  ['이미지 첨부 · 붙여넣기나 끌어다 놓기도 돼요', 'Attach images · paste or drag them in too', '附加图片 · 也可以粘贴或拖放'],
  ['첨부한 이미지', 'Attached images', '已附加的图片'],
  ['첨부 이미지 {index}', 'Attached image {index}', '附加图片 {index}'],
  ['이미지 {count}장', '{count} image(s)', '{count} 张图片'],
  ['이미지 빼기', 'Remove image', '移除图片'],
  ['이미지 저장 중…', 'Saving image…', '正在保存图片…'],
  ['PNG, JPG, GIF, WebP 이미지만 첨부할 수 있어요.', 'Only PNG, JPG, GIF and WebP images can be attached.', '只能附加 PNG、JPG、GIF、WebP 图片。'],
  ['이미지는 한 번에 5장까지 보낼 수 있어요.', 'You can send up to 5 images at a time.', '一次最多可以发送 5 张图片。'],
  ['이미지는 한 장에 10MB까지 첨부할 수 있어요.', 'Each image can be up to 10 MB.', '每张图片最大 10 MB。'],
  ['이미지를 저장하는 중이에요. 잠시 후 보내 주세요.', 'Still saving your images. Send again in a moment.', '正在保存图片。请稍后再发送。'],
  ['첨부한 이미지를 확인해 주세요.', 'Please take a look at the attached images.', '请查看附加的图片。'],
  ['이미지 내용을 읽지 못했어요.', 'Could not read the image.', '无法读取图片内容。'],
  ['첨부한 이미지를 찾지 못했어요. 이미지를 다시 첨부해 주세요.', 'The attached image is missing. Attach it again.', '找不到附加的图片。请重新附加。'],
  ['요청이 너무 길어요. 8000자 이하로 줄여서 보내 주세요.', 'The request is too long. Shorten it to 8,000 characters or fewer.', '请求过长。请缩短到 8000 个字符以内再发送。'],
  ['AI 연결을 확인하는 중이에요. 잠시 후 다시 보내 주세요.', 'Checking the AI connection. Try sending again in a moment.', '正在确认 AI 连接。请稍后再发送。'],
  ['전송 대기 중인 요청이 너무 많아요. 앞의 요청이 전송된 뒤 보내 주세요.', 'Too many requests are queued. Send this after the earlier ones go out.', '排队的请求过多。请等前面的请求发送后再发送。'],
  ['AI가 입력을 받을 수 있게 되면 자동으로 보내요.', 'Sends automatically when the AI can take input.', 'AI 可以接收输入时会自动发送。'],
  ['AI 작업이 끝나면 자동으로 보내요.', 'Sends automatically when the AI finishes its work.', 'AI 完成当前工作后会自动发送。'],
  ['앞의 요청이 끝나면 자동으로 보내요.', 'Sends automatically when the earlier request finishes.', '前一个请求完成后会自动发送。'],
  ['AI가 터미널에서 응답을 기다려요. 응답하면 이어서 보내요.', 'The AI is waiting for a response in the terminal. Sends after you respond.', 'AI 正在终端中等待响应。响应后会继续发送。'],
  ['터미널 입력창에 쓰던 글이 있어요. 비우면 자동으로 보내요.', 'The terminal input has unsent text. Sends automatically once it is cleared.', '终端输入框中有未发送的文字。清空后会自动发送。'],
  ['터미널 화면을 확인하면 자동으로 보내요.', 'Sends automatically once the terminal screen is confirmed.', '确认终端画面后会自动发送。'],
  ['AI 연결을 확인하면 자동으로 보내요.', 'Sends automatically once the AI connection is confirmed.', '确认 AI 连接后会自动发送。'],
  ['요약 완료 시 게임', 'Game when the summary finishes', '摘要完成时的游戏'],
  ['요약 화면의 게임 접기 방식', 'How the game folds in summary mode', '摘要界面中游戏的收起方式'],
  ['요약 끝나면 자동 접히기', 'Collapse when the summary finishes', '摘要完成后自动收起'],
  ['상시 펼치기', 'Keep expanded', '保持展开'],
  ['2048 표시', '2048 visibility', '2048 显示'],
  ['요약 화면의 게임 표시 방식', 'When to show the game in summary mode', '摘要界面中游戏的显示方式'],
  ['항상 표시', 'Always show', '始终显示'],
  ['AI 요약 중에만 표시', 'Only while AI is summarizing', '仅在 AI 生成摘要时显示'],
  ['2048 사용', 'Play 2048', '使用 2048'],
  ['요약 화면 게임을 자동으로 접는 때 · 게임은 늘 열 수 있음', 'When the summary game folds itself · it can always be reopened', '摘要界面游戏自动收起的时机 · 随时可以再打开'],
  ['AI 작업·요약이 끝나면 접기', 'Fold when the AI work and summary finish', 'AI 工作和摘要结束后收起'],
  ['언제나 사용', 'Any time', '随时使用'],
  ['분석 재시도 대기', 'Waiting to retry analysis', '等待重试分析'],
  ['사용 한도가 풀리면 분석을 다시 시도합니다.', 'Analysis will retry when the usage limit clears.', '用量限制解除后将重试分析。'],
  ['요청이 중단됐어요', 'Request interrupted', '请求已中断'],
  ['중단됨', 'Interrupted', '已中断'],
  ['터미널에서 수행 기록을 확인한 뒤 다음 요청을 이어가세요.', 'Check the execution record in the terminal, then continue with your next request.', '在终端中查看执行记录后，继续发送下一个请求。'],
  ['같은 대화에 연결됨', 'Connected to the same conversation', '已连接到同一对话'],
  ['화면을 바꿔도 대화는 이어져요', 'Your conversation continues across views', '切换视图后对话仍会继续'],
  ['이번 요청 진행 상태', 'Current request progress', '当前请求进度'],
  ['요청 전달', 'Request sent', '请求发送'],
  ['같은 AI 세션으로 전달됩니다.', 'Sent to the same AI session.', '发送到同一个 AI 会话。'],
  ['지난 요청', 'Past requests', '以往请求'],
  ['최신순', 'Newest first', '最新优先'],
  ['{count}개', '{count}', '{count} 个'],
  ['판단', 'Decision', '决定'],
  ['멈춘 요청이에요.', 'This request was stopped.', '此请求已停止。'],
  ['요청이 중단됐어요.', 'This request was interrupted.', '此请求已中断。'],
  ['요약하지 못했어요 · 누르면 AI 원문을 볼 수 있어요', 'Could not summarize · open it to read the AI reply', '未能生成摘要 · 点击查看 AI 原文'],
  ['AI가 작업 중 · 요약은 답이 끝나면 붙어요', 'AI is working · the summary follows its reply', 'AI 正在处理 · 回复结束后附上摘要'],
  ['요약이 없어요.', 'No summary.', '没有摘要。'],
  ['연결 확인 중', 'Checking connection', '正在检查连接'],
  ['AI 답변은 도착했어요. 요청과 결과를 비교해 요약으로 정리하고 있어요.', 'The AI reply is here. We are comparing your request and its result to prepare the summary.', 'AI 回复已到达。正在比较请求与结果并整理摘要。'],
  ['다음 요청을 입력하세요.', 'Write your next request.', '输入下一个请求。'],
  ['답변과 요약이 도착했어요', 'Your reply and summary are ready', '回复和摘要已就绪'],
  ['다음 요청을 바로 이어갈 수 있어요.', 'You can continue with your next request.', '可以继续发送下一个请求。'],
  ['결과를 판단할 구체적인 내용이 아직 부족해요.', 'There is not enough concrete evidence to assess the result yet.', '目前还没有足够的具体证据来判断结果。'],
  ['답변은 완료, 요약은 정리 중', 'Reply complete, summary in progress', '回复已完成，摘要整理中'],
  ['작업 내용을 분석 중입니다.', 'Analyzing the work so far.', '正在分析当前工作。'],
  ['새로운 결과가 도착하면 요약을 이어서 정리합니다.', 'The summary will continue as new results arrive.', '新结果到达后会继续整理摘要。'],
  ['완료된 답변을 읽기 쉬운 요약으로 정리합니다.', 'Preparing a readable summary of the completed reply.', '正在将已完成的回复整理为易读的摘要。'],
  ['AI 답변을 기다리고 있어요', 'Waiting for the AI reply', '正在等待 AI 回复'],
  ['응답 필요', 'Response needed', '需要响应'],
  ['대기 중', 'Waiting', '等待中'],
  ['정리 중', 'Summarizing', '整理中'],
  ['Whitebox 요약', 'Whitebox summary', 'Whitebox 摘要'],
  ['AI 답변', 'AI reply', 'AI 回复'],
  ['복사', 'Copy', '复制'],
  ['원래 답변 보기', 'View original reply', '查看原始回复'],
  ['요약을 복사했어요.', 'Summary copied.', '已复制摘要。'],
  ['본문 {count}자', '{count} characters', '正文 {count} 字'],
  ['항목 {count}개', '{count} items', '{count} 项'],
  ['초안 구성별 항목 수', 'Items per section', '各部分项目数'],
  ['{count}건', '{count}', '{count} 项'],
  ['{time} 저장 · 본문은 저장한 파일에서 읽어요', 'Saved {time} · the text is read from the saved file', '{time} 已保存 · 正文读取自保存的文件'],
  ['Jev가 모양을 골랐어요', 'Shape chosen by Jev', '由 Jev 选择形式'],
  ['요약 모델이 모양을 골랐어요', 'Shape chosen by the summary model', '由摘要模型选择形式'],
  ['남은 일', 'Still to do', '待办事项'],
  ['기록으로 확인', 'Seen in the record', '记录已确认'],
  ['AI 보고', 'Reported by the AI', 'AI 报告'],
  ['높음', 'High', '高'],
  ['중간', 'Medium', '中'],
  ['낮음', 'Low', '低'],
  ['여기서 대화를 비웠어요', 'Conversation cleared here', '此处已清空对话'],
  ['대화를 압축했어요', 'Conversation compacted', '已压缩对话'],
  ['비우기 전 대화 {count}개 보기', 'Show {count} requests before the clear', '查看清空前的 {count} 条请求'],
  ['대화를 비웠어요.', 'Conversation cleared.', '对话已清空。'],
  ['AI는 앞의 대화를 기억하지 않아요. 지난 요청에서 이전 요약을 다시 볼 수 있어요.', 'The AI no longer remembers the earlier conversation. Past requests still show its summaries.', 'AI 不再记得之前的对话。可在历史请求中查看之前的摘要。'],
  ['초안', 'Draft', '草稿'],
  ['코드 변경', 'Code change', '代码变更'],
  ['설명 · 답', 'Answer', '解答'],
  ['조사 · 리뷰', 'Review', '审查'],
  ['판단 요청', 'Decision needed', '需要决定'],
  ['리뷰', 'Review', '审查'],
  ['바꾼 것', 'What changed', '变更内容'],
  ['확인하지 못한 것', 'Not verified', '未验证'],
  ['찾은 것 · 심각한 순', 'Findings · most severe first', '发现 · 按严重程度'],
  ['살펴보지 못한 범위', 'Not covered', '未覆盖范围'],
  ['근거와 설명', 'Reasons', '依据与说明'],
  ['정할 것', 'To decide', '待决定'],
  ['초안 요약', 'Draft summary', '草稿摘要'],
  ['초안 구성', 'Draft outline', '草稿结构'],
  ['초안 전체 보기', 'Show the full draft', '查看完整草稿'],
  ['파일 열기', 'Open file', '打开文件'],
  ['초안 복사', 'Copy draft', '复制草稿'],
  ['보내기 전에 정할 것', 'Decide before sending', '发送前需决定'],
  ['초안에 남은 점', 'Open points in the draft', '草稿中的待定事项'],
  ['초안을 복사했어요.', 'Draft copied.', '已复制草稿。'],
  ['초안을 찾지 못했어요.', 'Could not find the draft.', '找不到草稿。'],
  ['초안을 불러오는 중…', 'Loading the draft…', '正在加载草稿…'],
  ['초안 파일을 찾지 못했어요.', 'Could not find the draft file.', '找不到草稿文件。'],
  ['초안 파일이 옮겨졌거나 지워졌어요.', 'The draft file was moved or deleted.', '草稿文件已被移动或删除。'],
  ['초안이 너무 커서 여기서 보여 줄 수 없어요. 파일로 열어 주세요.', 'The draft is too large to show here. Open the file instead.', '草稿太大，无法在此显示。请打开文件。'],
  ['다시 분석하지 못했습니다', 'Reanalysis failed', '重新分析失败'],
  ['최종 분석을 완료하지 못했습니다', 'Final analysis could not be completed', '未能完成最终分析'],
  ['추가 분석을 완료하지 못했습니다', 'Additional analysis could not be completed', '未能完成补充分析'],
  ['기존 분석은 보존했습니다. 다시 분석하는 과정에서 오류가 발생했습니다.', 'The existing analysis is preserved. An error occurred during reanalysis.', '已保留现有分析，重新分析时发生错误。'],
  ['작업 중 작성된 분석은 보존했습니다. 최종 답변은 다시 검토해 주세요.', 'The in-progress analysis is preserved. Review the final reply again.', '已保留工作进行中的分析，请重新审查最终回复。'],
  ['이전 분석은 보존했습니다. 이후 갱신된 기록은 다시 검토해 주세요.', 'The previous analysis is preserved. Review the records updated since then.', '已保留先前分析，请重新审查此后更新的记录。'],
  ['진행 중 기록의 분석 · 최종 결과 미반영', 'Analysis of work in progress · final result not included', '进行中记录的分析 · 未包含最终结果'],
  ['기존 검토 완료', 'Existing review complete', '原有审查已完成'],
  ['추가 검토 필요', 'Further review needed', '需要补充审查'],
  ['실패 상세', 'Error details', '错误详情'],
  ['다시 검토', 'Review again', '重新审查'],
  ['머리 식히기 · 2048', 'Take a breather · 2048', '放松一下 · 2048'],
  ['접기', 'Collapse', '收起'],
  ['새 게임', 'New game', '新游戏'],
  ['점수', 'Score', '分数'],
  ['최고', 'Best', '最高'],
  ['더 움직일 수 없어요. 새 게임에 도전하세요.', 'No moves left. Try a new game.', '无法继续移动，试试新游戏。'],
  ['요약 완료 · 위에서 결과를 확인하세요.', 'Summary ready · Read the result above.', '摘要已完成 · 请查看上方结果。'],
  ['요약 완료 · 대화에서 결과를 확인하세요.', 'Summary ready · Read the result in the conversation.', '摘要已完成 · 请在对话中查看结果。'],
  ['2048 달성! 계속 이어갈 수 있어요.', 'You reached 2048! Keep going.', '达成 2048！可以继续玩。'],
  ['같은 숫자를 합쳐 2048을 만들어 보세요.', 'Merge matching numbers to reach 2048.', '合并相同数字，达成 2048。'],
  ['보드를 클릭한 뒤 방향키 · 스와이프 · 아래 버튼으로 이동', 'Click the board, then use arrow keys, swipe, or the buttons below.', '点击棋盘后，使用方向键、滑动或下方按钮移动。'],
  ['2048 게임 보드', '2048 game board', '2048 游戏棋盘'],
  ['위쪽', 'Up', '上'],
  ['아래쪽', 'Down', '下'],
  ["AI가 작업 중입니다.", "AI is working.", "AI 正在工作。"],
  ["Enter 전송 · Shift+Enter 줄바꿈", "Enter to send · Shift+Enter for a new line", "Enter 发送 · Shift+Enter 换行"],
  ["작업 중 보낸 요청은 전송 대기로 보관합니다.", "Messages sent while working are queued.", "工作期间发送的请求将排队等待。"],
  ["앱이 다시 시작되었습니다. 전송 상태를 확인해 주세요.", "The app restarted. Check the delivery status.", "应用已重启，请确认发送状态。"],
  ['화면에서 숨기기', 'Hide from view', '从视图中隐藏'],
  ['터미널 종료', 'Terminate terminal', '终止终端'],
  ['휴지통으로 이동', 'Move to trash', '移入回收站'],
  ['화면에 표시된 터미널이 없습니다.', 'No terminals are visible.', '当前没有显示的终端。'],
  ['왼쪽 터미널을 선택하면 다시 표시됩니다.', 'Select a terminal on the left to show it again.', '选择左侧终端以再次显示。'],
  ['터미널 닫기', 'Close terminal', '关闭终端'],
  ['복원 중…', 'Restoring…', '正在恢复…'],
  ['백그라운드 작업', 'Background tasks', '后台任务'],
  ['모니터', 'Monitors', '监视'],
  ['백그라운드에서 {n}개 돌고 있어요', '{n} running in the background', '{n} 个在后台运行'],
  ['도움 AI', 'Helper AI', '辅助 AI'],
  ['명령', 'Command', '命令'],
  ['외 {n}개', '{n} more', '另外 {n} 个'],
  ['감시 중', 'Watching', '监视中'],
  ['명령어', 'Commands', '命令'],
  ['내장', 'Built-in', '内置'],
  ['사용자', 'User', '用户'],
  ['프로젝트', 'Project', '项目'],
  ['스킬', 'Skill', '技能'],
  ['플러그인', 'Plugin', '插件'],
  ['↑↓ 선택 · Tab/Enter 입력 · Esc 닫기', '↑↓ to choose · Tab/Enter to insert · Esc to close', '↑↓ 选择 · Tab/Enter 输入 · Esc 关闭'],
  ['실행 중', 'Running', '运行中'],
  ['작업 내역 보기', 'View tasks', '查看任务'],
  ['작업 내역 닫기', 'Close task details', '关闭任务详情'],
  ['추가 작업', 'More tasks', '更多任务'],
  ['분', 'm', '分'],
  ['초', 's', '秒'],
  ['이 터미널의 AI 토큰 사용량을 아직 확인하지 못했습니다.', 'AI token usage for this terminal is not yet available.', '尚未获取此终端的 AI 令牌用量。'],
  ['— 토큰', '— tokens', '— 令牌'],
  ['전체', 'Total', '总计'],
  ['마지막 확인', 'Last checked', '上次检查'],
  ['이 터미널에 연결된 AI 대화의 누적 사용량입니다.', 'Cumulative usage of the AI conversation connected to this terminal.', '此终端所连接 AI 对话的累计用量。'],
  ['캐시 입력은 입력 합계에 포함되며 중복 합산하지 않습니다.', 'Cached input is included in total input and is not counted twice.', '缓存输入已包含在输入总量中，不重复累加。'],
  ['기록 일부만 확인되어 관측된 사용량의 하한을 표시합니다.', 'Only part of the history is available; this is the observed lower bound.', '仅获取部分记录，显示已观测用量的下限。'],
  ['터미널 제거를 확인하지 못해 창을 닫지 않았습니다.', 'Terminal removal could not be confirmed, so the pane remains open.', '无法确认终端已移除，因此保留面板。'],
  ['세션 종료됨 · 출력과 검토 기록 보관', 'Session stopped · output and review records kept', '会话已终止 · 保留输出和审查记录'],
  ['종료된 기록', 'Stopped records', '已终止的记录'],
  ['종료된 기록 복원', 'Restore stopped records', '恢复已终止的记录'],
  ['종료된 터미널 기록 · 읽기 전용', 'Stopped terminal records · read only', '已终止的终端记录 · 只读'],
  ['터미널 세션이 바뀌어 종료하지 않았습니다.', 'The terminal identity changed; it was not stopped.', '终端身份已改变，未终止该会话。'],
  ['세션 종료를 확인하지 못해 휴지통으로 옮기지 않았습니다.', 'The session could not be confirmed stopped, so it was not moved to trash.', '无法确认会话已终止，因此未移入回收站。'],
  [
    "인스턴스를 영구 삭제할까요?",
    "Permanently delete this instance?",
    "永久删除此会话？"
  ],
  [
    "실행 중인 프로그램도 종료됩니다. 삭제 후에는 이 인스턴스를 복구할 수 없습니다.",
    "Running programs will stop. This instance cannot be restored after deletion.",
    "运行中的程序也将终止。删除后无法恢复此会话。"
  ],
  [
    "영구 삭제",
    "Delete permanently",
    "永久删除"
  ],
  [
    "실행 중 · 자동 검토 중지",
    "Running · automatic review paused",
    "运行中 · 自动审查已暂停"
  ],
  [
    "종료된 세션 · 기록 복구",
    "Exited session · restore history",
    "已结束的会话 · 恢复记录"
  ],
  [
    "실행 세션 없음 · 새 셸로 복구 (이전 실행·출력은 이어지지 않음)",
    "Session unavailable · restore as a new shell (previous process and output cannot continue)",
    "会话不可用 · 以新 shell 恢复（无法继续之前的进程和输出）"
  ],
  [
    "새 셸로 복구",
    "Restore as new shell",
    "以新 shell 恢复"
  ],
  [
    "복구하지 못했습니다:",
    "Restore failed:",
    "恢复失败："
  ],
  [
    "삭제하지 못했습니다:",
    "Delete failed:",
    "删除失败："
  ],
  [
    "복구",
    "Restore",
    "恢复"
  ],
  [
    "휴지통이 비어 있습니다.",
    "Trash is empty.",
    "回收站为空。"
  ],
  [
    "휴지통으로 이동",
    "Move to trash",
    "移入回收站"
  ],
  [
    "이 인스턴스를 휴지통으로 이동",
    "Move this instance to trash",
    "将此会话移入回收站"
  ],
  [
    "이 프로젝트에 터미널 추가",
    "Add terminal to this project",
    "为此项目添加终端"
  ],
  [
    "프로젝트 목록에서 삭제",
    "Remove from project list",
    "从项目列表移除"
  ],
  [
    "터미널 추가",
    "Add terminal",
    "添加终端"
  ],
  [
    "프로젝트 없는 세션이 여기에 표시됩니다.",
    "Sessions outside projects appear here.",
    "不属于项目的会话显示在这里。"
  ],
  [
    "터미널 입력",
    "Terminal input",
    "终端输入"
  ],
  [
    "터미널 분할 크기",
    "Terminal split size",
    "终端拆分尺寸"
  ],
  [
    "터미널 열기",
    "Open terminal",
    "打开终端"
  ],
  [
    "프로젝트 추가",
    "Add project",
    "添加项目"
  ],
  [
    "터미널에서 바로 시작하세요.",
    "Start in the terminal.",
    "从终端开始。"
  ],
  [
    "셸을 열고 평소처럼 명령어를 입력하세요.",
    "Open a shell and enter commands as usual.",
    "打开 shell，像平时一样输入命令。"
  ],
  [
    "claude, codex도 이 터미널에서 실행합니다.",
    "Run claude or codex in this terminal too.",
    "也可在此终端运行 claude 或 codex。"
  ],
  [
    " 연결된 터미널 ",
    " Connected terminals: ",
    " 关联终端数："
  ],
  [
    "개와 실행 중인 프로그램도 종료됩니다.",
    " and their running programs will stop.",
    "，以及其中运行的程序也将终止。"
  ],
  [
    " 프로젝트를 앱 목록에서 삭제합니다.",
    " will be removed from the project list.",
    "将从项目列表中移除。"
  ],
  [
    "CLI 기본 모델",
    "CLI default model",
    "CLI 默认模型"
  ],
  [
    "이전 기록 · ",
    "Earlier reading · ",
    "此前记录 · "
  ],
  [
    " 약 ",
    " approximately ",
    " 约 "
  ],
  [
    "% 사용",
    "% used",
    "% 已使用"
  ],
  [
    "구독 사용률 확인 중…",
    "Checking subscription usage…",
    "正在查询订阅使用率…"
  ],
  [
    "구독 사용률 확인 불가",
    "Subscription usage unavailable",
    "无法查询订阅使用率"
  ],
  [
    " 확인<br/>",
    " observed<br/>",
    "查询<br/>"
  ],
  [
    "최신 사용률이 아닐 수 있습니다.",
    "This reading may be out of date.",
    "此记录可能不是最新使用率。"
  ],
  [
    "계정 전체 사용량이며 다른 작업도 포함됩니다.",
    "Account-wide usage, including other tasks.",
    "这是账户总使用量，包含其他任务。"
  ],
  [
    "이번 분석만의 한도 소모율은 계산할 수 없습니다.",
    "The allowance used by this analysis alone cannot be calculated.",
    "无法计算仅本次分析消耗的额度比例。"
  ],
  [
    "직접 입력",
    "Custom model ID",
    "自定义模型 ID"
  ],
  [
    "다음 분석부터 선택한 모델을 사용합니다.",
    "The selected model will be used for the next analysis.",
    "下一次分析将使用所选模型。"
  ],
  [
    "모델 ID의 형식을 확인해 주세요.",
    "Check the model ID format.",
    "请检查模型 ID 格式。"
  ],
  [
    "다음 분석부터 적용됩니다.",
    "Applies to the next analysis.",
    "从下一次分析起生效。"
  ],
  [
    "선택한 터미널 없음",
    "No terminal selected",
    "未选择终端"
  ],
  [
    "현재 탭 · ",
    "Current tab · ",
    "当前标签 · "
  ],
  [
    "터미널을 먼저 열어 주세요",
    "Open a terminal first",
    "请先打开终端"
  ],
  [
    "터미널을 클릭하면 이 패널도 해당 터미널의 검토로 바뀝니다.",
    "Click a terminal to see its review here.",
    "点击终端即可在此查看对应的审查。"
  ],
  [
    "현재 터미널 검토",
    "Current terminal",
    "当前终端审查"
  ],
  [
    "자동 검토 꺼짐",
    "Automatic review off",
    "自动审查已关闭"
  ],
  [
    "요청과 출력을 기다리는 중",
    "Waiting for requests and output",
    "等待请求与输出"
  ],
  [
    "새 출력 모으는 중",
    "Collecting new output",
    "正在收集新输出"
  ],
  [
    "셸 사용 중",
    "Shell active",
    "Shell 使用中"
  ],
  [
    "연결 확인 필요",
    "Connection needs attention",
    "请检查连接"
  ],
  [
    "분석중…",
    "Analyzing…",
    "正在分析…"
  ],
  [
    "관찰한 내용의 AI 해석",
    "AI interpretation of observed output",
    "AI 对已观察输出的解读"
  ],
  [
    "검토를 완료하지 못했습니다",
    "Review could not finish",
    "未能完成审查"
  ],
  [
    "내 요청과 AI가 한 일을 비교하고 있어요.",
    "Comparing your request with the AI's work.",
    "正在比较您的请求与 AI 的工作。"
  ],
  [
    "초 경과",
    " seconds elapsed",
    "秒已过"
  ],
  [
    "최대 3분 후 시간 초과로 종료됩니다.",
    "Times out after 3 minutes.",
    "最多 3 分钟后超时结束。"
  ],
  [
    "분석이 끝나면 여기에 표시됩니다.",
    "Results will appear here.",
    "分析完成后将在此显示结果。"
  ],
  [
    "터미널 작업은 계속할 수 있어요.",
    "You can keep working in the terminal.",
    "您可以继续在终端工作。"
  ],
  [
    "작업하면, 이해도 함께.",
    "Understand as you work.",
    "边工作，边理解。"
  ],
  [
    "이 터미널에서 AI에게 요청하면",
    "Ask the AI in this terminal; we compare",
    "在此终端向 AI 提出请求，"
  ],
  [
    "말한 내용과 작업 결과를 비교합니다.",
    "your request with its reported work.",
    "我们会比较您的要求与工作结果。"
  ],
  [
    "터미널에서 ",
    "In the terminal, run ",
    "在终端中运行 "
  ],
  [
    " 또는 ",
    " or ",
    " 或 "
  ],
  [
    " 실행</p>",
    "</p>",
    "</p>"
  ],
  [
    "평소처럼 자연어로 작업 요청",
    "Describe your task as usual",
    "像平时一样用自然语言提出任务"
  ],
  [
    "요청 · 실제 작업 · 차이를 이곳에서 확인",
    "See your request, the work, and any differences here",
    "在此查看请求、实际工作与差异"
  ],
  [
    "화면 기록을 설정한 모델로 분석합니다.",
    "The selected model analyzes captured terminal output.",
    "使用所选模型分析终端画面记录。"
  ],
  [
    "AI 계정의 사용량이 발생하며 설정에서 끌 수 있습니다.",
    "Uses your AI allowance; you can turn it off in settings.",
    "会消耗 AI 账户额度，可在设置中关闭。"
  ],
  [
    "이전 분석 결과 · ",
    "Previous analysis · ",
    "上次分析 · "
  ],
  [
    "개 요청 · ",
    " requests · ",
    "个请求 · "
  ],
  [
    "새 출력 반영 대기",
    "New output awaiting analysis",
    "新输出等待分析"
  ],
  [
    " 기준</span>",
    "</span>",
    "为准</span>"
  ],
  [
    "출력상 요청과 맞아요",
    "Reported work matches the request",
    "输出中的工作符合请求"
  ],
  [
    "요청과 다른 부분이 있어요",
    "Some work differs from the request",
    "部分工作与请求不同"
  ],
  [
    "아직 확인이 필요해요",
    "More evidence needed",
    "仍需更多证据"
  ],
  [
    "이해하기",
    "Understand",
    "理解"
  ],
  [
    "확인할 부분",
    "What to check",
    "待确认事项"
  ],
  [
    "검증 상태",
    "Verification",
    "验证状态"
  ],
  [
    "내 요청",
    "Your request",
    "您的请求"
  ],
  [
    "AI가 한 일",
    "What the AI did",
    "AI 所做的工作"
  ],
  [
    "이전 요청 ",
    "Earlier request ",
    "此前请求 "
  ],
  [
    "이전 터미널에는 검토 연결 식별자가 없습니다. 새 터미널을 열면 이해·검토가 연결됩니다.",
    "This older terminal has no review identity. Open a new terminal to connect review.",
    "旧终端没有审查连接标识。请打开新终端以连接审查。"
  ],
  [
    "기존 배치로 돌아가기",
    "Restore layout",
    "恢复布局"
  ],
  [
    "Whitebox 앱에서 실행해 주세요.",
    "Open this in Whitebox.",
    "请在 Whitebox 应用中打开。"
  ],
  [
    "내 작업 공간",
    "My workspace",
    "我的工作区"
  ],
  [
    "셸 다시 연결 중…",
    "Reconnecting shell…",
    "正在重新连接 shell…"
  ],
  [
    "셸 연결됨",
    "Shell connected",
    "Shell 已连接"
  ],
  [
    "실행 중",
    "Running",
    "运行中"
  ],
  [
    "종료됨",
    "Exited",
    "已结束"
  ],
  [
    "개 터미널",
    " terminals",
    "个终端"
  ],
  [
    "터미널",
    "Terminal",
    "终端"
  ],
  [
    "분할",
    "Split",
    "拆分"
  ],
  [
    " 삭제",
    " Delete",
    " 删除"
  ]
];
  const bySource = new Map(messages.map(row => [row[0], row]));
  const pattern = new RegExp(messages.map(row => row[0]).sort((a, b) => b.length - a.length).map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gu');
  function t(source) {
    const locale = window.WhiteboxI18n?.getLocale() || 'ko';
    const column = { en: 1, 'zh-CN': 2 }[locale];
    return column ? source.replace(pattern, key => bySource.get(key)[column]) : source;
  }
  const msg = (parts, ...values) => parts.map((part, index) => t(part) + (index < values.length ? values[index] : '')).join('');

  // Markup drawn once (the window frame, dialogs, a terminal's header) keeps
  // its Korean source here, so a language change translates it again in place
  // instead of reloading the window. Lists that are redrawn are not recorded:
  // their render functions translate them again.
  const ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt'];
  const translatable = new RegExp(pattern.source, 'u');
  const sources = new WeakMap();
  const tracked = new Set();
  function remember(node, key, source, shown) {
    if (!translatable.test(source)) return;
    const entry = sources.get(node) || {};
    entry[key] = { source, shown };
    sources.set(node, entry);
  }
  /** Tag for markup drawn once: mount(element)`...` draws it (as msg would) and remembers its source text. */
  const mount = element => (parts, ...values) => draw(element, parts, values);
  function draw(element, parts, values) {
    const source = parts.map((part, index) => part + (index < values.length ? values[index] : '')).join('');
    element.innerHTML = msg(parts, ...values);
    const twin = document.createElement('template');
    twin.innerHTML = source;
    const walk = root => document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    const shownWalker = walk(element), sourceWalker = walk(twin.content);
    for (;;) {
      const shown = shownWalker.nextNode(), original = sourceWalker.nextNode();
      if (!shown || !original) break;
      // The two trees differ only in text; anything else means stop recording.
      if (shown.nodeType !== original.nodeType || shown.nodeName !== original.nodeName) break;
      if (shown.nodeType === Node.TEXT_NODE) remember(shown, 'text', original.data, shown.data);
      else for (const name of ATTRIBUTES) {
        if (original.hasAttribute(name)) remember(shown, name, original.getAttribute(name), shown.getAttribute(name));
      }
    }
    tracked.add(element);
    return element;
  }
  /** Translate remembered markup into the current language. Text the app has since changed is left alone. */
  function retranslate() {
    for (const element of [...tracked]) {
      if (!element.isConnected) tracked.delete(element); else translate(element);
    }
  }
  /** The same for one element, also while it is off the page (a screen kept for its next showing). */
  function translate(element) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      const entry = sources.get(node);
      if (!entry) continue;
      for (const [key, value] of Object.entries(entry)) {
        const current = key === 'text' ? node.data : node.getAttribute(key);
        if (current !== value.shown) continue;
        value.shown = t(value.source);
        if (key === 'text') node.data = value.shown; else node.setAttribute(key, value.shown);
      }
    }
  }
  window.WhiteboxWorkspaceI18n = Object.freeze({ t, msg, mount, retranslate, translate });
})();
