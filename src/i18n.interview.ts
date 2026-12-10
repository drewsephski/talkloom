// src/i18n.interview.ts
//
// Settings › Interview (src/components/settings/InterviewSettings.tsx and
// src/components/settings/interview/parts.tsx). English source → [ru, zh, ja,
// es], one row per string. Same shape as src/i18n.answerLength.ts.
//
// The rows must match the strings those files pass to t() exactly:
// src/components/__tests__/InterviewSettings2026_12_10.test.mjs fails on a
// missing row or a leftover row.

type Row = readonly [ru: string, zh: string, ja: string, es: string];

const ROWS: Record<string, Row> = {
  // Page
  'Tell Talkloom about you and this conversation. Its answers will use your real experience, in your words.': ['Расскажите Talkloom о себе и об этом разговоре. Ответы будут опираться на ваш реальный опыт и звучать вашими словами.', '告诉 Talkloom 你的情况和这次对话的内容。它会用你的真实经历、以你的口吻回答。', 'あなたとこの会話のことを Talkloom に教えてください。実際の経験をもとに、あなたらしい言葉で答えます。', 'Háblale a Talkloom de ti y de esta conversación. Sus respuestas usarán tu experiencia real, con tus palabras.'],
  'Use my interview profile': ['Использовать мой профиль для интервью', '使用我的面试资料', '面接プロフィールを使う', 'Usar mi perfil de entrevista'],
  'When off, answers ignore everything on this page. Nothing is deleted.': ['Если выключено, ответы не учитывают ничего с этой страницы. Ничего не удаляется.', '关闭后，回答会忽略本页的所有内容。不会删除任何内容。', 'オフにすると、このページの内容は回答に使われません。削除はされません。', 'Si está desactivado, las respuestas ignoran todo lo de esta página. No se borra nada.'],
  'Your saved profile could not be opened, so this page is empty. The old file is kept. Unlock your computer’s password store and try again, or start over here.': ['Сохранённый профиль не удалось открыть, поэтому страница пуста. Старый файл сохранён. Разблокируйте хранилище паролей компьютера и повторите попытку или начните заново.', '无法打开已保存的资料，所以本页是空的。旧文件已保留。请解锁电脑的密码存储后重试，或在此重新填写。', '保存済みのプロフィールを開けなかったため、このページは空です。元のファイルは残っています。パソコンのパスワード保管庫のロックを解除してもう一度試すか、ここで作り直してください。', 'No se pudo abrir tu perfil guardado, así que esta página está vacía. El archivo anterior se conserva. Desbloquea el almacén de contraseñas del equipo e inténtalo de nuevo, o empieza de cero aquí.'],
  'This computer’s password store is not available, so your profile is saved with weaker protection.': ['Хранилище паролей компьютера недоступно, поэтому профиль сохраняется с более слабой защитой.', '此电脑的密码存储不可用，因此资料以较弱的保护方式保存。', 'このパソコンのパスワード保管庫を使えないため、プロフィールは弱い保護で保存されます。', 'El almacén de contraseñas de este equipo no está disponible, así que tu perfil se guarda con menos protección.'],
  'Try again': ['Повторить', '重试', 'もう一度試す', 'Reintentar'],
  'Something went wrong. Try again.': ['Что-то пошло не так. Повторите попытку.', '出了点问题，请重试。', '問題が発生しました。もう一度お試しください。', 'Algo salió mal. Inténtalo de nuevo.'],

  // This conversation
  'This conversation': ['Этот разговор', '这次对话', 'この会話', 'Esta conversación'],
  'Choose what it is. Each type keeps its own notes.': ['Выберите тип разговора. У каждого типа свои заметки.', '选择对话类型。每种类型各有自己的备注。', '種類を選んでください。メモは種類ごとに保存されます。', 'Elige qué es. Cada tipo guarda sus propias notas.'],
  'Meeting': ['Встреча', '会议', '会議', 'Reunión'],
  'Sales call': ['Звонок по продажам', '销售通话', '商談', 'Llamada de ventas'],
  'Negotiation': ['Переговоры', '谈判', '交渉', 'Negociación'],
  'Presentation': ['Презентация', '演讲', 'プレゼン', 'Presentación'],
  'Another conversation': ['Другой разговор', '其他对话', 'その他の会話', 'Otra conversación'],
  'You are the candidate.': ['Вы кандидат.', '你是候选人。', 'あなたは候補者です。', 'Eres el candidato.'],
  'A work call or catch-up.': ['Рабочий созвон или обсуждение.', '工作通话或同步。', '仕事の通話や打ち合わせ。', 'Una llamada de trabajo o puesta al día.'],
  'You are selling.': ['Вы продаёте.', '你在销售。', 'あなたが売る側です。', 'Tú vendes.'],
  'You want good terms.': ['Вам нужны хорошие условия.', '你想争取好条件。', '良い条件を目指します。', 'Quieres buenas condiciones.'],
  'You present, they ask.': ['Вы выступаете и отвечаете на вопросы.', '你演讲并回答提问。', '発表して質問に答えます。', 'Presentas y respondes preguntas.'],
  'Describe it yourself.': ['Опишите сами.', '由你来描述。', '自由に説明できます。', 'Descríbelo tú.'],
  'About this job': ['Об этой вакансии', '关于这份工作', 'この仕事について', 'Sobre este puesto'],
  'About this meeting': ['Об этой встрече', '关于这次会议', 'この会議について', 'Sobre esta reunión'],
  'About this sale': ['Об этой продаже', '关于这次销售', 'この商談について', 'Sobre esta venta'],
  'About this negotiation': ['Об этих переговорах', '关于这次谈判', 'この交渉について', 'Sobre esta negociación'],
  'About this presentation': ['Об этой презентации', '关于这次演讲', 'このプレゼンについて', 'Sobre esta presentación'],
  'About this conversation': ['Об этом разговоре', '关于这次对话', 'この会話について', 'Sobre esta conversación'],
  'Paste the job description, notes about the company and who you will speak to.': ['Вставьте описание вакансии, заметки о компании и о том, с кем будете говорить.', '粘贴职位描述、公司备注以及面谈对象。', '求人内容、会社のメモ、話す相手を貼り付けてください。', 'Pega la descripción del puesto, notas sobre la empresa y con quién hablarás.'],
  'Paste the agenda, who will be there and what you want from it.': ['Вставьте повестку, список участников и чего вы хотите добиться.', '粘贴议程、参会人员以及你想达成的目标。', '議題、参加者、得たい結果を貼り付けてください。', 'Pega el orden del día, quién asistirá y qué quieres conseguir.'],
  'Paste what you sell, the price, who the customer is and answers to common objections.': ['Вставьте, что вы продаёте, цену, кто клиент и ответы на частые возражения.', '粘贴你销售的产品、价格、客户信息以及常见异议的回答。', '商品、価格、お客様の情報、よくある反論への答えを貼り付けてください。', 'Pega qué vendes, el precio, quién es el cliente y respuestas a objeciones comunes.'],
  'Paste your goal, your limits and what the other side wants.': ['Вставьте вашу цель, ваши границы и чего хочет другая сторона.', '粘贴你的目标、底线以及对方的诉求。', '目標、譲れない線、相手の希望を貼り付けてください。', 'Pega tu objetivo, tus límites y lo que quiere la otra parte.'],
  'Paste your outline, key points and the questions you expect.': ['Вставьте план, ключевые тезисы и ожидаемые вопросы.', '粘贴提纲、要点以及预计会被问到的问题。', '構成、要点、想定される質問を貼り付けてください。', 'Pega tu esquema, los puntos clave y las preguntas que esperas.'],
  'Say what this conversation is, your part in it and how you want to answer.': ['Опишите разговор, вашу роль в нём и как вы хотите отвечать.', '说明这是什么对话、你的角色以及你想怎样回答。', 'どんな会話か、あなたの役割、どう答えたいかを書いてください。', 'Di qué conversación es, tu papel en ella y cómo quieres responder.'],

  // Text boxes
  'Add from a file': ['Добавить из файла', '从文件添加', 'ファイルから追加', 'Añadir desde un archivo'],
  'Undo': ['Отменить', '撤销', '元に戻す', 'Deshacer'],
  '{n} of {max} characters': ['{n} из {max} символов', '{n} / {max} 个字符', '{n} / {max} 文字', '{n} de {max} caracteres'],
  '{n} characters too long. Shorten it to save.': ['Лишних символов: {n}. Сократите текст, чтобы сохранить.', '超出 {n} 个字符。请缩短后再保存。', '{n} 文字超えています。短くすると保存されます。', 'Sobran {n} caracteres. Acórtalo para guardarlo.'],
  'Add': ['Добавить', '添加', '追加', 'Añadir'],
  'That is the most you can add. Delete one to add another.': ['Больше добавить нельзя. Удалите один пункт, чтобы добавить другой.', '已达到上限。删除一项后才能再添加。', 'これ以上追加できません。1 つ削除すると追加できます。', 'No puedes añadir más. Elimina uno para añadir otro.'],

  // Your background
  'Your background': ['Ваш опыт', '你的背景', 'あなたの経歴', 'Tu experiencia'],
  'Answers only use experience you write here. Nothing is made up.': ['Ответы используют только опыт, который вы здесь указали. Ничего не выдумывается.', '回答只会使用你在这里写下的经历，不会编造。', '回答にはここに書いた経験だけを使い、作り話はしません。', 'Las respuestas solo usan la experiencia que escribas aquí. No se inventa nada.'],
  'Résumé': ['Резюме', '简历', '履歴書', 'Currículum'],
  'Paste your résumé, or add it from a PDF, Word or text file.': ['Вставьте резюме или добавьте его из файла PDF, Word или текстового файла.', '粘贴简历，或从 PDF、Word 或文本文件添加。', '履歴書を貼り付けるか、PDF、Word、テキストファイルから追加してください。', 'Pega tu currículum o añádelo desde un archivo PDF, Word o de texto.'],
  'Projects and stories': ['Проекты и истории', '项目与故事', 'プロジェクトとエピソード', 'Proyectos e historias'],
  'What you built, problems you solved, results with real numbers.': ['Что вы создали, какие задачи решили, результаты с реальными цифрами.', '你做过什么、解决过什么问题、带真实数字的成果。', '作ったもの、解決した問題、実際の数字での成果。', 'Lo que creaste, problemas que resolviste y resultados con cifras reales.'],
  'For each one: what was going on, what you did and how it turned out.': ['Для каждого: что происходило, что вы сделали и чем всё закончилось.', '每一项写明：当时的情况、你做了什么、结果如何。', 'それぞれに、状況、あなたがしたこと、結果を書いてください。', 'Para cada uno: qué pasaba, qué hiciste y cómo terminó.'],

  // Details about you
  'Details about you': ['Сведения о вас', '关于你的细节', 'あなたの詳細', 'Detalles sobre ti'],
  'Coming from Menace? There, choose “Copy as JSON”, then paste it here. You can also ask another AI assistant what it knows about you.': ['Переходите с Menace? Выберите там «Copy as JSON» и вставьте сюда. Можно также спросить другого ИИ-помощника, что он знает о вас.', '从 Menace 迁移？在 Menace 中选择“Copy as JSON”，然后粘贴到这里。也可以问另一个 AI 助手它对你的了解。', 'Menace からの移行ですか？ Menace で「Copy as JSON」を選び、ここに貼り付けてください。ほかの AI アシスタントに、あなたについて知っていることを聞くこともできます。', '¿Vienes de Menace? Allí, elige «Copy as JSON» y pégalo aquí. También puedes preguntar a otro asistente de IA qué sabe de ti.'],
  'Paste details': ['Вставить сведения', '粘贴细节', '詳細を貼り付け', 'Pegar detalles'],
  'Paste the JSON here': ['Вставьте JSON сюда', '在此粘贴 JSON', 'ここに JSON を貼り付け', 'Pega el JSON aquí'],
  'Choose a file': ['Выбрать файл', '选择文件', 'ファイルを選択', 'Elegir un archivo'],
  'Copy question for another AI': ['Скопировать вопрос для другого ИИ', '复制给另一个 AI 的提问', 'ほかの AI への質問をコピー', 'Copiar la pregunta para otra IA'],
  'Copy as JSON': ['Скопировать как JSON', '复制为 JSON', 'JSON としてコピー', 'Copiar como JSON'],
  'Added {facts} details and {voice} voice examples.': ['Добавлено: сведений — {facts}, примеров речи — {voice}.', '已添加 {facts} 条细节和 {voice} 条说话示例。', '詳細 {facts} 件と話し方の例 {voice} 件を追加しました。', 'Se añadieron {facts} detalles y {voice} ejemplos de tu forma de hablar.'],
  'About you': ['О вас', '关于你', 'あなたについて', 'Sobre ti'],
  'Background': ['Биография', '背景', '経歴', 'Trayectoria'],
  'Work history': ['Опыт работы', '工作经历', '職歴', 'Historial laboral'],
  'Projects': ['Проекты', '项目', 'プロジェクト', 'Proyectos'],
  'Goals': ['Цели', '目标', '目標', 'Objetivos'],
  'Interests': ['Интересы', '兴趣', '興味', 'Intereses'],
  'Preferences': ['Предпочтения', '偏好', '好み', 'Preferencias'],
  'Limits': ['Ограничения', '限制', '制約', 'Límites'],
  'Ongoing': ['Текущее', '持续事项', '継続中のこと', 'En curso'],
  'Answer format': ['Формат ответа', '回答格式', '回答の形式', 'Formato de respuesta'],
  'Avoid': ['Избегать', '避免', '避けること', 'Evitar'],

  // How you talk
  'How you talk': ['Как вы говорите', '你的说话方式', 'あなたの話し方', 'Cómo hablas'],
  'Answers copy this style. They never repeat these examples as facts.': ['Ответы перенимают этот стиль, но не выдают примеры за факты.', '回答会模仿这种风格，但不会把这些示例当作事实。', '回答はこの話し方をまねます。例の内容を事実として使うことはありません。', 'Las respuestas imitan este estilo. Nunca repiten estos ejemplos como hechos.'],
  'Examples of you talking': ['Примеры вашей речи', '你说话的例子', '話し方の例', 'Ejemplos de cómo hablas'],
  'Paste a few answers the way you would really say them.': ['Вставьте несколько ответов так, как вы сказали бы их на самом деле.', '粘贴几段你真实会说的回答。', '実際に話すとおりの答えをいくつか貼り付けてください。', 'Pega algunas respuestas tal como las dirías de verdad.'],
  'So, the way I usually handle that is…': ['Ну, обычно я делаю так…', '嗯，我通常的做法是……', 'そうですね、普段はこうしています…', 'Bueno, lo que suelo hacer es…'],
  'Words you like to use': ['Слова, которые вы любите', '你喜欢用的词', 'よく使う言葉', 'Palabras que te gusta usar'],
  'to be honest': ['честно говоря', '说实话', '正直に言うと', 'la verdad'],
  'Words to avoid': ['Слова, которых избегать', '要避免的词', '使いたくない言葉', 'Palabras que evitar'],
  'leverage': ['синергия', '赋能', 'シナジー', 'sinergia'],

  // Check and delete
  'Check and delete': ['Проверка и удаление', '查看与删除', '確認と削除', 'Revisar y eliminar'],
  'Your profile is saved encrypted on this computer. It is only sent to the AI you chose, with your questions.': ['Профиль хранится на этом компьютере в зашифрованном виде. Он отправляется только выбранному вами ИИ вместе с вашими вопросами.', '你的资料加密保存在此电脑上，只会随你的提问发送给你选择的 AI。', 'プロフィールはこのパソコンに暗号化して保存されます。送信先は選んだ AI だけで、質問と一緒に送られます。', 'Tu perfil se guarda cifrado en este equipo. Solo se envía a la IA que elegiste, junto con tus preguntas.'],
  'What the AI sees': ['Что видит ИИ', 'AI 看到的内容', 'AI に渡る内容', 'Lo que ve la IA'],
  'The exact text added to each question. With a long profile, the parts that fit the question are picked.': ['Точный текст, который добавляется к каждому вопросу. Из длинного профиля выбираются части, подходящие к вопросу.', '附加到每个问题的原文。资料较长时，会挑选与问题相关的部分。', '質問ごとに追加される文章そのものです。プロフィールが長いときは、質問に合う部分が選ばれます。', 'El texto exacto que se añade a cada pregunta. Si el perfil es largo, se eligen las partes que encajan con la pregunta.'],
  'Show': ['Показать', '显示', '表示', 'Mostrar'],
  'Nothing. Your interview profile is turned off.': ['Ничего. Профиль для интервью выключен.', '没有内容。你的面试资料已关闭。', '何もありません。面接プロフィールはオフです。', 'Nada. Tu perfil de entrevista está desactivado.'],
  'Your details are left out, because Profile history is not shared with AI providers. You can change that in AI Providers.': ['Ваши сведения не передаются, потому что «История профиля» не доступна провайдерам ИИ. Это можно изменить в разделе «Провайдеры ИИ».', '你的细节未包含在内，因为“个人资料历史”未与 AI 提供商共享。可在“AI 提供商”中更改。', 'プロフィール履歴を AI プロバイダーと共有しない設定のため、あなたの詳細は含まれていません。AI プロバイダーの設定で変更できます。', 'Tus detalles no se incluyen porque el historial de perfil no se comparte con los proveedores de IA. Puedes cambiarlo en Proveedores de IA.'],
  '{n} characters. Your current AI model gets up to {max} characters of your profile.': ['Символов: {n}. Текущая модель ИИ получает не более {max} символов профиля.', '{n} 个字符。当前 AI 模型最多接收 {max} 个字符的资料。', '{n} 文字。現在の AI モデルにはプロフィールを最大 {max} 文字まで渡します。', '{n} caracteres. Tu modelo de IA actual recibe hasta {max} caracteres de tu perfil.'],
  'Delete everything': ['Удалить всё', '全部删除', 'すべて削除', 'Eliminar todo'],
  'Remove everything on this page from this computer.': ['Удалить всё с этой страницы с этого компьютера.', '从此电脑中删除本页的所有内容。', 'このページの内容をすべてこのパソコンから削除します。', 'Elimina de este equipo todo lo de esta página.'],
  'This deletes your résumé, notes, details and voice examples. You cannot undo it.': ['Будут удалены резюме, заметки, сведения и примеры речи. Отменить это нельзя.', '这会删除你的简历、备注、细节和说话示例，且无法撤销。', '履歴書、メモ、詳細、話し方の例を削除します。元に戻せません。', 'Esto elimina tu currículum, notas, detalles y ejemplos de habla. No se puede deshacer.'],
};

const column = (i: 0 | 1 | 2 | 3): Record<string, string> =>
  Object.fromEntries(Object.entries(ROWS).map(([english, row]) => [english, row[i]]));

export const INTERVIEW_EN = Object.freeze(Object.keys(ROWS));
export const INTERVIEW_RU = column(0);
export const INTERVIEW_ZH = column(1);
export const INTERVIEW_JA = column(2);
export const INTERVIEW_ES = column(3);
