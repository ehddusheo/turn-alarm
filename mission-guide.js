const scenes = [
  [
    /독서|책(?:을)?\s*(읽|펼)|読書|本を読|阅读|閱讀|看书|看書|\b(reading|read (?:a |the )?book|lecture|lire|lesen|lectura|leer|leitura|ler)\b/i,
    "book",
    "an open printed book, with both facing pages and the center fold visible",
  ],
  [
    /요가|스트레칭|필라테스|운동\s*매트|ヨガ|瑜伽|\b(yoga|pilates|stretch(?:ing)?)\b/i,
    "mat",
    "an unrolled exercise mat lying flat on the floor",
  ],
  [
    /일기|감사\s*노트|日記|日记|\b(journal(?:ing)?|diary|tagebuch|diario)\b/i,
    "notebook",
    "an open paper notebook with visible handwriting",
  ],
  [
    /물(?:을)?\s*(마시|한\s*잔|컵)|수분\s*섭취|水を飲|喝水|\b(?:drink water|glass of water|water break|hydration|beber agua|boire de l’eau)\b/i,
    "water",
    "a transparent glass or reusable bottle containing visible drinking water",
  ],
  [
    /산책|달리기|러닝|헬스|운동|ジョギング|散歩|跑步|散步|\b(?:walk(?:ing)?|run(?:ning)?|jog(?:ging)?|workout|gym|exercise|correr|promenade)\b/i,
    "shoes",
    "a pair of athletic shoes set on the floor or being worn, ready for walking or exercise",
  ],
  [
    /공부|과제|숙제|인강|시험\s*준비|勉強|学习|學習|\b(?:study(?:ing)?|homework|estudiar|étudier|lernen)\b/i,
    "study",
    "an open study notebook or textbook with a pen beside it on a desk",
  ],
  [
    /양치|칫솔|歯磨き|刷牙|brush\s+(?:my\s+|your\s+)?teeth|toothbrush/i,
    "brush",
    "a toothbrush with toothpaste on its bristles",
  ],
  [
    /요리|식사\s*준비|料理|做饭|做飯|\b(?:cook(?:ing)?|meal prep|cocinar|cuisiner|kochen)\b/i,
    "food",
    "food ingredients laid out on a kitchen counter or cutting board",
  ],
];

const wording = {
  ko: [
    (scene) => `${scene} 찍어 주세요.`,
    [
      "책의 양쪽 페이지가 보이게",
      "바닥에 펼친 운동 매트가 보이게",
      "손글씨가 적힌 노트가 보이게",
      "물이 담긴 투명한 컵이나 병이 보이게",
      "준비한 운동화가 보이게",
      "펼친 교재나 노트와 필기구가 보이게",
      "치약을 짠 칫솔이 보이게",
      "준비한 식재료가 보이게",
    ],
    (title) => `‘${title}’에 쓸 도구나 자료가 보이게 찍어 주세요.`,
  ],
  en: [
    (scene) => `Take a photo of ${scene}.`,
    [
      "an open book with both pages visible",
      "your exercise mat spread out on the floor",
      "an open notebook with handwriting visible",
      "a clear glass or bottle containing water",
      "the trainers you’ve set out",
      "your open study materials and a pen",
      "your toothbrush with toothpaste on it",
      "the ingredients you’ve laid out",
    ],
    (title) => `Take a photo of the materials you’ve set out for “${title}.”`,
  ],
  ja: [
    (scene) => `${scene}撮影してください。`,
    [
      "開いた本の左右のページが見えるように",
      "床に広げたマットが見えるように",
      "手書きの文字が見えるようにノートを",
      "水が入った透明なコップやボトルを",
      "用意した運動靴を",
      "開いた教材と筆記具を",
      "歯磨き粉をつけた歯ブラシを",
      "用意した食材を",
    ],
    (title) => `「${title}」に使う道具や資料が見えるように撮影してください。`,
  ],
  zh: [
    (scene) => `请拍一张照片，${scene}。`,
    [
      "让书摊开的两页都清晰可见",
      "让铺在地上的运动垫清晰可见",
      "让笔记本上的手写内容清晰可见",
      "让装着水的透明杯子或水瓶清晰可见",
      "让准备好的运动鞋清晰可见",
      "让摊开的学习资料和笔清晰可见",
      "让挤好牙膏的牙刷清晰可见",
      "让准备好的食材清晰可见",
    ],
    (title) => `请拍下「${title}」要用到的工具或材料。`,
  ],
  es: [
    (scene) => `Haz una foto de ${scene}.`,
    [
      "un libro abierto con las dos páginas visibles",
      "la esterilla extendida en el suelo",
      "un cuaderno abierto con texto manuscrito",
      "un vaso o una botella transparente con agua",
      "las zapatillas que has preparado",
      "los apuntes abiertos y un bolígrafo",
      "el cepillo con pasta de dientes",
      "los ingredientes preparados",
    ],
    (title) => `Haz una foto de lo que has preparado para «${title}».`,
  ],
  fr: [
    (scene) => `Prends une photo de ${scene}.`,
    [
      "ton livre ouvert avec les deux pages visibles",
      "ton tapis de sport déplié au sol",
      "ton carnet ouvert avec du texte écrit à la main",
      "ton verre ou ta bouteille transparente avec de l’eau",
      "tes chaussures de sport préparées",
      "tes supports de révision ouverts avec un stylo",
      "ta brosse à dents avec du dentifrice",
      "tes ingrédients préparés",
    ],
    (title) =>
      `Prends une photo du matériel que tu as préparé pour « ${title} ».`,
  ],
  de: [
    (scene) => `Fotografiere ${scene}.`,
    [
      "ein aufgeschlagenes Buch mit zwei sichtbaren Seiten",
      "deine ausgerollte Sportmatte auf dem Boden",
      "dein offenes Heft mit sichtbarer Handschrift",
      "ein durchsichtiges Glas oder eine Flasche mit Wasser",
      "deine bereitgestellten Sportschuhe",
      "deine aufgeschlagenen Lernunterlagen und einen Stift",
      "deine Zahnbürste mit Zahnpasta",
      "deine vorbereiteten Zutaten",
    ],
    (title) => `Fotografiere, was du für „${title}“ vorbereitet hast.`,
  ],
  pt: [
    (scene) => `Tira uma foto de ${scene}.`,
    [
      "um livro aberto com as duas páginas visíveis",
      "um tapete de exercício aberto no chão",
      "um caderno aberto com anotações à mão",
      "um copo ou garrafa transparente com água",
      "os ténis que preparaste",
      "o material de estudo aberto e uma caneta",
      "uma escova com pasta de dentes",
      "os ingredientes preparados",
    ],
    (title) => `Tira uma foto do material que preparaste para «${title}».`,
  ],
  vi: [
    (scene) => `Hãy chụp ảnh ${scene}.`,
    [
      "cuốn sách đang mở với cả hai trang hiện rõ",
      "tấm thảm tập trải trên sàn",
      "cuốn sổ mở có chữ viết tay",
      "cốc hoặc chai trong suốt có nước",
      "đôi giày tập đã chuẩn bị",
      "tài liệu học đang mở và bút",
      "bàn chải có kem đánh răng",
      "nguyên liệu đã chuẩn bị",
    ],
    (title) => `Hãy chụp ảnh dụng cụ hoặc tài liệu đã chuẩn bị cho “${title}”.`,
  ],
  ru: [
    (scene) => `Сфотографируйте ${scene}.`,
    [
      "открытую книгу, чтобы были видны обе страницы",
      "разложенный на полу коврик для упражнений",
      "открытый блокнот с рукописным текстом",
      "прозрачный стакан или бутылку с водой",
      "подготовленную спортивную обувь",
      "открытые учебные материалы и ручку",
      "зубную щётку с пастой",
      "подготовленные ингредиенты",
    ],
    (title) => `Сфотографируйте то, что подготовили для занятия «${title}».`,
  ],
};

function language(title) {
  if (/\p{Script=Hangul}/u.test(title)) return "ko";
  if (
    /\p{Script=Hiragana}|\p{Script=Katakana}|読書|日記|勉強|料理/u.test(title)
  )
    return "ja";
  if (/\p{Script=Han}/u.test(title)) return "zh";
  if (/\p{Script=Cyrillic}/u.test(title)) return "ru";
  if (/[ăđơưếộ]|ọc sách|uống nước|tập thể dục/i.test(title)) return "vi";
  if (/[ãõ]|\b(leitura|ler|estudar|caminhada|beber água)\b/i.test(title))
    return "pt";
  if (
    /[ß]|\b(lesen|lernen|buch|tagebuch|abend|morgens|spaziergang)\b/i.test(
      title,
    )
  )
    return "de";
  if (
    /[œêèç]|\b(lecture|lire|midi|matin|soir|français|cuisiner|promenade)\b/i.test(
      title,
    )
  )
    return "fr";
  if (
    /[ñ¿¡]|\b(lectura|leer|estudiar|correr|cocinar|diario|clase|beber agua)\b/i.test(
      title,
    )
  )
    return "es";
  return /\p{Script=Latin}/u.test(title) ? "en" : "ko";
}

const otherScenes = [
  [/читать|чтение|книг|đọc sách/i, 0],
  [/йог|растяжк|giãn cơ/i, 1],
  [/дневник|nhật ký/i, 2],
  [/пить воду|стакан воды|uống nước/i, 3],
  [/прогулк|бег|тренировк|caminhada|spaziergang|đi bộ|chạy bộ/i, 4],
  [/уч[ёе]б|домашнее задание|estudar|học bài/i, 5],
  [/чистить зуб|đánh răng/i, 6],
  [/готовить|nấu ăn/i, 7],
];

const additionalScenes = {
  beverage: [
    "캔·병·컵에 담긴 음료가 보이게",
    "the drink in its can, bottle, or cup",
    "a recognizable beverage in a can, bottle, or cup",
  ],
  piano: [
    "피아노나 키보드의 건반이 보이게",
    "the piano or keyboard keys",
    "visible keys of a physical piano or musical keyboard",
  ],
  guitar: [
    "기타의 줄과 손이 놓이는 부분이 보이게",
    "the guitar strings and fretboard",
    "the strings and fretboard of a physical guitar",
  ],
  knitting: [
    "실과 뜨개바늘 또는 코바늘이 함께 보이게",
    "your yarn and knitting needles or crochet hook",
    "yarn together with knitting needles or a crochet hook",
  ],
  drawing: [
    "종이와 준비한 그림 도구가 함께 보이게",
    "your paper and drawing supplies",
    "paper with drawing pencils, paint brushes, or other art supplies next to it",
  ],
  plant: [
    "화분과 물뿌리개가 함께 보이게",
    "the potted plant and watering can together",
    "a potted houseplant beside a watering can or a container used to water it",
  ],
  desk: [
    "정리할 책상 위가 한눈에 보이게",
    "the desk surface you are about to tidy",
    "the surface of a work desk or study desk",
  ],
  laundry: [
    "빨랫감이 담긴 바구니가 보이게",
    "the laundry basket with clothes in it",
    "a laundry basket holding clothes",
  ],
  meditation: [
    "명상할 때 앉을 방석이나 의자가 보이게",
    "the cushion or chair you’ll sit on to meditate",
    "a meditation cushion or a chair prepared for sitting",
  ],
  cycling: [
    "자전거와 준비한 헬멧이 보이게",
    "your bicycle and helmet",
    "a bicycle with a cycling helmet beside it",
  ],
  cleaning: [
    "청소할 바닥과 준비한 청소 도구가 함께 보이게",
    "the floor and the cleaning tool you’ve set out",
    "a floor with a vacuum cleaner, mop or broom visible beside it",
  ],
  beauty: [
    "세면대에 준비한 세안용품이 보이게",
    "the face wash you’ve set by the sink",
    "facial cleanser or face wash beside a bathroom sink",
  ],
};
const clearActivities = [
  [
    /음료(?:수)?\s*(?:를\s*)?마시|^(?:탄산\s*)?음료(?:수)?$|\bdrink(?:ing)? (?:a )?(?:soda|soft drink|beverage)\b/i,
    "beverage",
  ],
  [/뜨개|코바늘|목도리\s*뜨기/i, "knitting"],
  [/반려식물|화분|식물에\s*물/i, "plant"],
  [/자전거|사이클링/i, "cycling"],
];

export function missionFromTitle(value, recommendedScene) {
  const raw = value.trim();
  const title = raw.replace(/[\s.。!?！？]+$/, "").trim() || raw;
  if (!title) return null;
  const locale = language(title);
  const [guide, examples, generic] = wording[locale];
  const activity = clearActivities.find(([pattern]) =>
    pattern.test(title),
  )?.[1];
  const extra = additionalScenes[recommendedScene || activity];
  if (extra && (locale === "ko" || locale === "en")) {
    return {
      preset: "custom",
      instruction: guide(extra[locale === "ko" ? 0 : 1]),
      question: extra[2],
    };
  }
  if (recommendedScene) {
    const index = scenes.findIndex(([, scene]) => scene === recommendedScene);
    if (index >= 0) {
      const [, scene, question] = scenes[index];
      return {
        preset: index < 3 ? scene : "custom",
        instruction: guide(examples[index]),
        question,
      };
    }
  }
  let index = scenes.findIndex(([pattern]) => pattern.test(title));
  if (index < 0)
    index = otherScenes.find(([pattern]) => pattern.test(title))?.[1] ?? -1;
  if (index < 0)
    return {
      preset: "custom",
      instruction: generic(title),
      question: raw,
      general: true,
    };
  const [, scene, question] = scenes[index];
  const preset = index < 3 ? scene : "custom";
  return { preset, instruction: guide(examples[index]), question };
}

export function evidenceScene(question) {
  if (question === additionalScenes.beverage[2]) return "beverage";
  return scenes.find(([, , condition]) => condition === question)?.[1];
}
