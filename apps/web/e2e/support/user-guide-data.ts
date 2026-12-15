/**
 * Demo data for the user-guide screenshots (`npm run docs:screenshots`).
 *
 * Seeds a small, realistic library — original articles written for the guide,
 * with vocabulary, quizzes, an adapted reading level, and a cached translation —
 * plus a learner, a teacher with a classroom, and an administrator, each with
 * enough activity that every documented screen has something to show. Dates
 * are relative to "now" so streaks and due reviews stay current.
 *
 * Runs only against the isolated `e2e*.db` SQLite database (see
 * `assertSafeE2eDatabaseUrl`); it resets that database first.
 */
import { randomUUID } from "node:crypto";
import { ArticleStatus, type Role } from "@prisma/client";

import { prisma } from "@/lib/database/prisma";
import { hashPassword } from "@/lib/account-admission/passwords";
import { articleHtmlToReaderText } from "@/lib/content-pipeline";
import { resetE2eDatabase } from "@/lib/testing/e2e-fixtures";

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = DAY_MS;

/** Password for every demo account (used by the mobile screenshots, which sign in through the app). */
export const DEMO_PASSWORD = "readwise-demo-2026";

export const DEMO_USERS = {
  learner: { id: "demo-maya", name: "Maya Chen", email: "maya@example.com" },
  teacher: { id: "demo-daniel", name: "Daniel Ortiz", email: "daniel@example.com" },
  admin: { id: "demo-alex", name: "Alex Rivera", email: "alex@example.com" },
  /** Signed up but not onboarded yet, for the onboarding screenshots. */
  newcomer: { id: "demo-jordan", name: "Jordan Lee", email: "jordan@example.com" },
} as const;

const DEMO_STUDENTS = [
  { id: "demo-student-sofia", name: "Sofia Rossi" },
  { id: "demo-student-kenji", name: "Kenji Watanabe" },
  { id: "demo-student-amara", name: "Amara Okafor" },
  { id: "demo-student-lucas", name: "Lucas Martin" },
] as const;

export const DEMO_ORGANIZATION_ID = "demo-org-riverside";
export const DEMO_CLASSROOM_ID = "demo-class-period3";
export const DEMO_ASSIGNMENT_ID = "demo-assignment-bees";
export const DEMO_TEXT_SET_ID = "demo-textset-cities";

type DemoArticle = {
  id: string;
  title: string;
  author: string;
  source: string;
  category: string;
  difficulty: string;
  difficultyScore: number;
  daysAgo: number;
  excerpt: string;
  paragraphs: string[];
  vocabulary: { word: string; explanation: string; example: string }[];
  quiz: { question: string; options: string[]; correctIndex: number; explanation: string; skillTag: string }[];
};

/** Original short articles written for the guide; none is copied from a publication. */
export const DEMO_ARTICLES: DemoArticle[] = [
  {
    id: "demo-bees",
    title: "How Honeybees Keep Their Hive Cool",
    author: "Priya Nair",
    source: "ReadWise Demo",
    category: "science",
    difficulty: "B1",
    difficultyScore: 46,
    daysAgo: 1,
    excerpt: "On hot summer days, thousands of bees work together like a living air conditioner.",
    paragraphs: [
      "On a hot summer afternoon, the inside of a beehive can become dangerously warm. The young bees, still growing inside wax cells, need a steady temperature of about 35 degrees Celsius. If the hive gets much hotter, they may not develop properly.",
      "To solve this problem, honeybees work together like a living air conditioner. Some bees stand at the entrance and beat their wings very fast. This moves air through the hive and pushes hot air out. Scientists call this behaviour fanning.",
      "Other bees fly out to collect water. They bring small drops back and spread them on the wax. As the water evaporates, it takes heat away, in the same way that sweat cools our skin. On very hot days, a large colony can use more than a litre of water.",
      "No single bee controls this process. Each bee reacts to the temperature around it, and the colony as a whole keeps the hive comfortable. Researchers study this kind of teamwork because it may help engineers design buildings that cool themselves without using much electricity.",
    ],
    vocabulary: [
      { word: "colony", explanation: "A large group of insects or animals that live together.", example: "The colony stored enough honey for the winter." },
      { word: "evaporate", explanation: "To change from a liquid into a gas, usually because of heat.", example: "The puddles evaporated quickly in the sun." },
      { word: "steady", explanation: "Not changing much; staying at the same level.", example: "The baby birds need a steady supply of food." },
      { word: "behaviour", explanation: "The way an animal or person acts.", example: "Scientists filmed the birds to study their behaviour." },
    ],
    quiz: [
      { question: "Why do bees beat their wings at the hive entrance?", options: ["To scare away other insects", "To move hot air out of the hive", "To dry the honey", "To call other bees home"], correctIndex: 1, explanation: "Fanning moves air through the hive and pushes hot air out.", skillTag: "main_idea" },
      { question: "How does water help cool the hive?", options: ["Bees drink it to stay cool", "It makes the wax heavier", "It takes heat away as it evaporates", "It blocks the sunlight"], correctIndex: 2, explanation: "Evaporating water carries heat away, like sweat on skin.", skillTag: "textual_evidence" },
      { question: "What does the last paragraph suggest about engineers?", options: ["They want to keep bees in buildings", "They could learn from how bees cool the hive", "They have already copied the hive design", "They think bees use too much water"], correctIndex: 1, explanation: "The text says the teamwork may help engineers design self-cooling buildings.", skillTag: "point_of_view" },
    ],
  },
  {
    id: "demo-rooftops",
    title: "A City That Turned Its Rooftops Green",
    author: "Tomás Herrera",
    source: "ReadWise Demo",
    category: "environment",
    difficulty: "B1",
    difficultyScore: 49,
    daysAgo: 2,
    excerpt: "Gardens on top of offices and schools are making one city cooler, quieter, and greener.",
    paragraphs: [
      "Ten years ago, most of the roofs in the city centre were flat, grey, and empty. Today, many of them are covered with grass, flowers, and small vegetable gardens. The change started with a simple rule: every new building with a flat roof must include some plants.",
      "Green roofs do more than look nice. The soil and plants absorb rainwater, so less water rushes into the streets during heavy storms. In summer, the plants shade the roof, and the rooms below stay several degrees cooler. Bees and birds have also returned to parts of the city where they had not been seen for years.",
      "The roofs are not free. Building owners have to make sure the structure is strong enough, and the gardens need regular care. To help, the city offers grants that cover part of the cost. Some schools use their roofs as outdoor classrooms, where students grow tomatoes and measure rainfall.",
      "Other cities are now watching closely. Planners say the idea works best when it is part of a wider plan that also includes parks, trees along the streets, and better public transport.",
    ],
    vocabulary: [
      { word: "absorb", explanation: "To take in a liquid or other substance.", example: "The sponge absorbed the spilled milk." },
      { word: "grant", explanation: "Money given by a government or organisation for a particular purpose.", example: "The museum received a grant to repair its roof." },
      { word: "structure", explanation: "Something that has been built, such as a building or bridge.", example: "Engineers checked the structure after the earthquake." },
    ],
    quiz: [
      { question: "What rule started the change?", options: ["All roofs must be painted white", "New flat-roofed buildings must include plants", "Cars are not allowed in the city centre", "Every school must have a garden"], correctIndex: 1, explanation: "The first paragraph describes the rule for new buildings with flat roofs.", skillTag: "textual_evidence" },
      { question: "Which is NOT a benefit mentioned in the article?", options: ["Cooler rooms in summer", "Less water in the streets after storms", "Cheaper electricity bills for everyone", "Bees and birds returning"], correctIndex: 2, explanation: "The article does not mention electricity bills.", skillTag: "main_idea" },
    ],
  },
  {
    id: "demo-sleep",
    title: "Why Sleep Helps You Remember New Words",
    author: "Hannah Fischer",
    source: "ReadWise Demo",
    category: "health",
    difficulty: "B2",
    difficultyScore: 61,
    daysAgo: 3,
    excerpt: "Researchers have found that the brain keeps practising vocabulary while we sleep.",
    paragraphs: [
      "Anyone who has learned a language knows the frustration of forgetting a word you studied the day before. A growing body of research suggests that sleep plays a surprisingly active role in whether new vocabulary sticks.",
      "In one experiment, volunteers learned a list of invented words in the evening. Half of them slept normally, while the other half stayed awake. The next morning, the group that had slept remembered significantly more words, and they were also better at using them in new sentences.",
      "Scientists believe that during deep sleep, the brain replays recent experiences and gradually connects new information to what it already knows. This process, known as consolidation, turns fragile memories into more durable ones.",
      "The practical lesson is encouraging. Reviewing new words shortly before bed, and then getting a full night's rest, may be one of the most efficient study habits a learner can adopt.",
    ],
    vocabulary: [
      { word: "consolidation", explanation: "The process of making something stronger or more permanent.", example: "Sleep helps the consolidation of memories." },
      { word: "durable", explanation: "Able to last for a long time without breaking or fading.", example: "These boots are durable enough for mountain walks." },
      { word: "frustration", explanation: "The feeling of being annoyed because you cannot do what you want.", example: "She sighed with frustration when the bus was late again." },
    ],
    quiz: [
      { question: "What did the sleeping group do better than the other group?", options: ["They invented more words", "They remembered and used more of the new words", "They learned the words faster in the evening", "They needed less sleep"], correctIndex: 1, explanation: "The sleeping group remembered more words and used them better.", skillTag: "textual_evidence" },
      { question: "What is 'consolidation' in this article?", options: ["A type of dream", "Turning fragile memories into durable ones", "A way to learn words faster", "Staying awake to study"], correctIndex: 1, explanation: "The third paragraph defines consolidation.", skillTag: "vocabulary_in_context" },
    ],
  },
  {
    id: "demo-night-train",
    title: "The Return of the Night Train",
    author: "Lena Kovač",
    source: "ReadWise Demo",
    category: "travel",
    difficulty: "B2",
    difficultyScore: 58,
    daysAgo: 4,
    excerpt: "Sleeper trains are coming back as travellers look for slower, lower-carbon journeys.",
    paragraphs: [
      "Not long ago, overnight trains seemed like a relic of the past. Cheap flights had made them slow and expensive by comparison, and many routes were cancelled. Now, sleeper services are returning across several countries.",
      "Part of the reason is climate. A train journey usually produces far less carbon dioxide than a short flight, and some travellers are willing to spend more time on the road to reduce their impact. Others simply enjoy the experience: falling asleep in one country and waking up in another.",
      "Rail companies have responded by buying modern carriages with small private cabins, power sockets, and better beds. Tickets can still cost more than a budget flight, but passengers save the price of a hotel night and arrive in the city centre rather than at a distant airport.",
    ],
    vocabulary: [
      { word: "relic", explanation: "Something old that survives from an earlier time.", example: "The old phone box is a relic of the 1980s." },
      { word: "carriage", explanation: "One of the separate parts of a train where passengers sit.", example: "We found two empty seats in the last carriage." },
    ],
    quiz: [
      { question: "Why did many night-train routes disappear?", options: ["Cheap flights made them less attractive", "The trains were too fast", "Nobody liked sleeping on trains", "Hotels became cheaper"], correctIndex: 0, explanation: "The first paragraph mentions cheap flights.", skillTag: "cause_effect" },
    ],
  },
  {
    id: "demo-farm-robots",
    title: "Small Robots That Help Farmers",
    author: "Grace Mwangi",
    source: "ReadWise Demo",
    category: "tech",
    difficulty: "B1",
    difficultyScore: 44,
    daysAgo: 5,
    excerpt: "Light, solar-powered robots are learning to remove weeds without chemicals.",
    paragraphs: [
      "Large tractors can damage soil because they are so heavy. A new generation of farm robots takes a different approach: they are small, light, and slow. Some are no bigger than a suitcase.",
      "These robots use cameras to tell the difference between crops and weeds. When they find a weed, they pull it out or cut it, so farmers can use fewer chemicals. Many of them run on solar panels and can work all day without stopping.",
      "The robots are still expensive, and they do not work well on every kind of field. But farmers who use them say they save time and protect the soil for the future.",
    ],
    vocabulary: [
      { word: "crop", explanation: "A plant grown in large amounts, usually for food.", example: "Rice is the main crop in this region." },
      { word: "weed", explanation: "A wild plant growing where it is not wanted.", example: "He spent the morning pulling weeds in the garden." },
    ],
    quiz: [
      { question: "How do the robots find weeds?", options: ["With cameras", "With sound", "By smell", "Farmers point them out"], correctIndex: 0, explanation: "The robots use cameras to tell crops from weeds.", skillTag: "textual_evidence" },
    ],
  },
  {
    id: "demo-library-bus",
    title: "A Library on Wheels",
    author: "Ana Lima",
    source: "ReadWise Demo",
    category: "culture",
    difficulty: "A2",
    difficultyScore: 28,
    daysAgo: 6,
    excerpt: "Every Tuesday, a blue bus full of books visits villages far from the nearest library.",
    paragraphs: [
      "Every Tuesday morning, a big blue bus drives into the small village of Santa Rita. It is not a normal bus. Inside, there are shelves with more than two thousand books.",
      "Children run to the bus after school. They choose picture books, comics, and stories about animals. Adults borrow novels, cookbooks, and books about gardening. The driver, Marta, knows almost everyone by name.",
      "The nearest library is forty kilometres away, so the bus is very important for the village. Marta says, \"When people read, they can travel anywhere, even if they never leave home.\"",
    ],
    vocabulary: [
      { word: "borrow", explanation: "To take something and return it later.", example: "Can I borrow your pen?" },
      { word: "shelf", explanation: "A flat board on a wall or in a cupboard for putting things on.", example: "The books are on the top shelf." },
    ],
    quiz: [
      { question: "How far is the nearest library from Santa Rita?", options: ["Four kilometres", "Fourteen kilometres", "Forty kilometres", "Four hundred kilometres"], correctIndex: 2, explanation: "The last paragraph says forty kilometres.", skillTag: "textual_evidence" },
    ],
  },
  {
    id: "demo-passwords",
    title: "What Makes a Good Password?",
    author: "Sam Becker",
    source: "ReadWise Demo",
    category: "tech",
    difficulty: "A2",
    difficultyScore: 33,
    daysAgo: 8,
    excerpt: "Long passwords made of simple words are often safer than short, complicated ones.",
    paragraphs: [
      "Many people think a good password must be short and difficult, like \"Tr0u8!e\". But experts say that long passwords are usually safer.",
      "A password made of four or five simple words, such as \"orange river quiet lamp\", is easy to remember but very hard for a computer to guess. The most important rule is to use a different password for every website.",
      "A password manager can help. It remembers all your passwords for you, so you only need to remember one.",
    ],
    vocabulary: [
      { word: "guess", explanation: "To give an answer without knowing if it is correct.", example: "Can you guess how old she is?" },
    ],
    quiz: [
      { question: "What is the most important rule in the article?", options: ["Use numbers in every password", "Change your password every day", "Use a different password for every website", "Never write passwords down"], correctIndex: 2, explanation: "The second paragraph calls this the most important rule.", skillTag: "main_idea" },
    ],
  },
  {
    id: "demo-tea",
    title: "The Science of a Perfect Cup of Tea",
    author: "Oliver Grant",
    source: "ReadWise Demo",
    category: "science",
    difficulty: "B1",
    difficultyScore: 41,
    daysAgo: 9,
    excerpt: "Water temperature and steeping time change the taste of tea more than most people think.",
    paragraphs: [
      "Tea is one of the most popular drinks in the world, but few people think about the chemistry inside their cup. The temperature of the water and the time the leaves spend in it change the taste a lot.",
      "Green tea tastes best with water that is hot but not boiling, around 80 degrees Celsius. Boiling water releases bitter substances from the leaves. Black tea, on the other hand, can handle hotter water.",
      "Steeping time matters too. After about three minutes, most of the flavour has left the leaves. If you wait much longer, the tea becomes stronger but also more bitter.",
    ],
    vocabulary: [
      { word: "steep", explanation: "To leave something in a liquid so that it becomes soft or gives its flavour.", example: "Steep the tea for three minutes." },
      { word: "bitter", explanation: "Having a strong, sharp taste that is not sweet.", example: "This coffee is too bitter for me." },
    ],
    quiz: [
      { question: "What happens if green tea is made with boiling water?", options: ["It becomes sweeter", "It tastes more bitter", "It loses its colour", "It cools down faster"], correctIndex: 1, explanation: "Boiling water releases bitter substances.", skillTag: "cause_effect" },
    ],
  },
];

/** The article most screenshots open in the reader. */
export const DEMO_READER_ARTICLE_ID = "demo-bees";

const A2_BEES_PARAGRAPHS = [
  "On a hot summer day, a beehive can get very warm inside. Baby bees live in small wax cells. They need the hive to stay at about 35 degrees.",
  "Bees work together to keep the hive cool. Some bees stand at the door and move their wings very fast. This pushes hot air out of the hive.",
  "Other bees bring water. They put small drops on the wax. When the water dries, the hive gets cooler, like sweat on our skin.",
  "No bee is the boss. Every bee helps a little, and together they keep the hive cool. Engineers want to learn from bees to make cool buildings.",
];

const ZH_BEES_TRANSLATION = [
  "在炎热的夏日午后，蜂巢内部可能会变得危险地闷热。仍在蜡巢房中发育的幼蜂需要稳定在约 35 摄氏度的温度。如果蜂巢变得更热，它们可能无法正常发育。",
  "为了解决这个问题，蜜蜂像一台活的空调一样协同工作。一些蜜蜂站在入口处飞快地扇动翅膀，让空气在蜂巢中流动，把热空气推出去。科学家把这种行为称为“扇风”。",
  "另一些蜜蜂飞出去采水。它们把小水滴带回来，涂在蜡上。水蒸发时会带走热量，就像汗水让我们的皮肤降温一样。在非常炎热的日子里，一个大蜂群可以用掉超过一升水。",
  "没有哪一只蜜蜂在控制这个过程。每只蜜蜂都会对周围的温度作出反应，整个蜂群共同让蜂巢保持舒适。研究人员研究这种团队合作，因为它可能帮助工程师设计几乎不耗电就能自我降温的建筑。",
];

function toHtml(paragraphs: string[]): string {
  return paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("\n");
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function wordCount(paragraphs: string[]): number {
  return paragraphs.join(" ").split(/\s+/).filter(Boolean).length;
}

/** `days` before today at `hour`; never in the future (today's later hours fall back to 30 minutes ago). */
function daysAgo(days: number, hour = 9): Date {
  const date = new Date(Date.now() - days * DAY_MS);
  date.setHours(hour, 0, 0, 0);
  return date.getTime() > Date.now() ? new Date(Date.now() - 30 * 60 * 1000) : date;
}

function startOfDay(days: number): Date {
  const date = new Date(Date.now() - days * DAY_MS);
  date.setHours(0, 0, 0, 0);
  return date;
}

async function seedArticles(): Promise<void> {
  const tags = new Map<string, string>();
  for (const article of DEMO_ARTICLES) {
    if (!tags.has(article.category)) {
      const tag = await prisma.tag.create({
        data: { name: article.category[0].toUpperCase() + article.category.slice(1), slug: article.category },
      });
      tags.set(article.category, tag.id);
    }
    await prisma.article.create({
      data: {
        id: article.id,
        slug: article.id.replace(/^demo-/, ""),
        title: article.title,
        author: article.author,
        source: article.source,
        sourceUrl: `https://example.com/readwise-demo/${article.id}`,
        excerpt: article.excerpt,
        content: toHtml(article.paragraphs),
        category: article.category,
        difficulty: article.difficulty,
        difficultyScore: article.difficultyScore,
        wordCount: wordCount(article.paragraphs),
        readingMinutes: Math.max(1, Math.round(wordCount(article.paragraphs) / 180)),
        status: ArticleStatus.PUBLISHED,
        reviewState: "approved",
        publishedAt: daysAgo(article.daysAgo, 7),
        tags: { create: { tagId: tags.get(article.category)! } },
        vocabulary: { create: article.vocabulary },
        quizQuestions: { create: article.quiz },
      },
    });
  }

  await prisma.articleLevel.create({
    data: {
      articleId: DEMO_READER_ARTICLE_ID,
      levelKey: "A2",
      title: "How Bees Keep Their Home Cool",
      content: toHtml(A2_BEES_PARAGRAPHS),
      wordCount: wordCount(A2_BEES_PARAGRAPHS),
      cefrLevel: "A2",
      source: "manual",
    },
  });
  await prisma.translation.create({
    data: { articleId: DEMO_READER_ARTICLE_ID, targetLang: "zh-Hans", content: ZH_BEES_TRANSLATION.join("\n\n") },
  });
  await prisma.writePrompt.create({
    data: {
      articleId: DEMO_READER_ARTICLE_ID,
      prompt: "Bees cool their hive by working together. Describe a time when a group you belonged to solved a problem together. What did each person do?",
    },
  });
  await prisma.readingSeries.create({
    data: {
      slug: "cities-and-climate",
      title: "Cities and Climate",
      description: "Four short reads about how cities, transport, and nature adapt to a warmer world.",
      targetLevelMin: "B1",
      targetLevelMax: "B2",
      topic: "environment",
      articleIds: ["demo-rooftops", "demo-night-train", "demo-farm-robots", "demo-bees"],
      status: "active",
      public: true,
    },
  });
}

async function createUser(
  user: { id: string; name: string; email: string },
  role: Role,
  englishLevel: string,
  topics: string[],
): Promise<void> {
  await prisma.user.create({
    data: {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: daysAgo(60),
      role,
      createdAt: daysAgo(60),
      passwordCredential: { create: { passwordHash: await hashPassword(DEMO_PASSWORD) } },
      profile: {
        create: { englishLevel, topics, completedAt: daysAgo(60), dailyGoal: 2, goalPath: "daily_news", timezone: "UTC" },
      },
    },
  });
}

/** Anchors `quote` the same way the reader does: offsets into `articleHtmlToReaderText`. */
async function anchorFor(articleId: string, quote: string) {
  const article = await prisma.article.findUniqueOrThrow({ where: { id: articleId }, select: { content: true } });
  const text = articleHtmlToReaderText(article.content);
  const startOffset = text.indexOf(quote);
  if (startOffset < 0) throw new Error(`Demo anchor quote not found in ${articleId}: ${quote}`);
  const endOffset = startOffset + quote.length;
  return {
    quote,
    startOffset,
    endOffset,
    prefix: text.slice(Math.max(0, startOffset - 24), startOffset),
    suffix: text.slice(endOffset, endOffset + 24),
  };
}

async function createHighlight(userId: string, articleId: string, quote: string, color: string, note?: string): Promise<void> {
  await prisma.highlight.create({ data: { userId, articleId, ...(await anchorFor(articleId, quote)), color, note } });
}

async function seedLearner(): Promise<void> {
  const learnerId = DEMO_USERS.learner.id;
  await createUser(DEMO_USERS.learner, "Reader", "B1", ["science", "environment", "travel", "tech"]);
  await prisma.levelHistory.createMany({
    data: [
      { userId: learnerId, level: "A2", changedAt: daysAgo(60) },
      { userId: learnerId, level: "B1", changedAt: daysAgo(21) },
    ],
  });
  await prisma.placementResult.create({
    data: {
      userId: learnerId,
      passageArticleId: "demo-library-bus",
      seedLevel: "A2",
      recommendedLevel: "B1",
      questionCount: 5,
      correctCount: 4,
      lookupCount: 2,
      completedAt: daysAgo(60),
    },
  });

  // A 12-day reading streak, with today's goal half done.
  const activity = Array.from({ length: 12 }, (_, index) => ({
    userId: learnerId,
    date: startOfDay(index),
    articlesRead: index === 0 ? 1 : 1 + (index % 3),
  }));
  await prisma.dailyActivity.createMany({ data: activity });

  const progress: [string, number, boolean, number][] = [
    ["demo-rooftops", 100, true, 2],
    ["demo-night-train", 100, true, 4],
    ["demo-library-bus", 100, true, 6],
    ["demo-passwords", 100, true, 8],
    ["demo-tea", 100, true, 9],
    ["demo-bees", 45, false, 0],
    ["demo-sleep", 20, false, 1],
  ];
  for (const [articleId, percent, completed, days] of progress) {
    await prisma.readingProgress.create({
      data: { userId: learnerId, articleId, percent, completed, completedAt: completed ? daysAgo(days, 20) : null, updatedAt: daysAgo(days, 20) },
    });
    if (completed) {
      const totalQuestions = DEMO_ARTICLES.find((article) => article.id === articleId)!.quiz.length;
      const correctCount = Math.max(1, totalQuestions - (days % 2));
      await prisma.quizAttempt.create({
        data: {
          userId: learnerId,
          articleId,
          correctCount,
          totalQuestions,
          scorePct: Math.round((correctCount / totalQuestions) * 100),
          completedAt: daysAgo(days, 20),
        },
      });
      await prisma.articleMastery.create({
        data: {
          userId: learnerId,
          articleId,
          readingCompletion: 1,
          quizScore: 0.8,
          comprehensionScore: 0.78,
          lastActivityAt: daysAgo(days, 20),
        },
      });
    }
  }

  const saved: [string, string, string, string, number][] = [
    ["evaporate", "To change from a liquid into a gas, usually because of heat.", "The puddles evaporated quickly in the sun.", "As the water evaporates, it takes heat away.", -1],
    ["colony", "A large group of insects or animals that live together.", "The colony stored enough honey for the winter.", "On very hot days, a large colony can use more than a litre of water.", 0],
    ["absorb", "To take in a liquid or other substance.", "The sponge absorbed the spilled milk.", "The soil and plants absorb rainwater.", -2],
    ["grant", "Money given by a government or organisation for a particular purpose.", "The museum received a grant to repair its roof.", "The city offers grants that cover part of the cost.", 3],
    ["relic", "Something old that survives from an earlier time.", "The old phone box is a relic of the 1980s.", "Overnight trains seemed like a relic of the past.", 5],
    ["carriage", "One of the separate parts of a train where passengers sit.", "We found two empty seats in the last carriage.", "Rail companies have bought modern carriages.", 7],
    ["steep", "To leave something in a liquid so that it gives its flavour.", "Steep the tea for three minutes.", "Steeping time matters too.", -1],
    ["borrow", "To take something and return it later.", "Can I borrow your pen?", "Adults borrow novels, cookbooks, and books about gardening.", 12],
  ];
  const articleForWord: Record<string, string> = {
    evaporate: "demo-bees", colony: "demo-bees", absorb: "demo-rooftops", grant: "demo-rooftops",
    relic: "demo-night-train", carriage: "demo-night-train", steep: "demo-tea", borrow: "demo-library-bus",
  };
  for (const [word, explanation, example, contextSentence, dueInDays] of saved) {
    await prisma.savedWord.create({
      data: {
        userId: learnerId,
        word,
        explanation,
        example,
        contextSentence,
        articleId: articleForWord[word],
        dueAt: new Date(Date.now() + dueInDays * DAY_MS),
        intervalDays: Math.max(1, dueInDays),
        repetitions: dueInDays > 2 ? 2 : 1,
        lastReviewedAt: daysAgo(2),
        createdAt: daysAgo(10),
      },
    });
    await prisma.wordMastery.create({
      data: {
        userId: learnerId,
        lemma: word,
        familiarity: dueInDays > 2 ? 0.7 : 0.35,
        exposures: 3,
        correctReviews: dueInDays > 2 ? 3 : 1,
        incorrectReviews: dueInDays > 2 ? 0 : 1,
        confidence: dueInDays > 2 ? 0.75 : 0.4,
        sourceArticleIds: [articleForWord[word]],
      },
    });
  }

  for (const [skill, confidence, evidenceCount] of [
    ["main_idea", 0.82, 9],
    ["textual_evidence", 0.74, 12],
    ["point_of_view", 0.55, 6],
    ["vocabulary_in_context", 0.68, 8],
    ["cause_effect", 0.61, 5],
  ] as const) {
    await prisma.skillMastery.create({ data: { userId: learnerId, skill, confidence, evidenceCount } });
  }

  await createHighlight(learnerId, "demo-bees", "honeybees work together like a living air conditioner", "yellow", "Nice metaphor — compare with the rooftop gardens article.");
  await createHighlight(learnerId, "demo-bees", "As the water evaporates, it takes heat away", "green");
  await createHighlight(learnerId, "demo-rooftops", "The soil and plants absorb rainwater", "blue", "Useful for my essay on flooding.");

  await prisma.tutorMessage.createMany({
    data: [
      { userId: learnerId, articleId: DEMO_READER_ARTICLE_ID, role: "user", content: "What does \"fanning\" mean here?", createdAt: daysAgo(0, 8) },
      {
        userId: learnerId,
        articleId: DEMO_READER_ARTICLE_ID,
        role: "assistant",
        content: "In this article, **fanning** means bees beating their wings very fast at the hive entrance. The moving air pushes hot air out, so the hive stays cool — like a fan in a room.",
        createdAt: new Date(daysAgo(0, 8).getTime() + 5000),
      },
    ],
  });

  const list = await prisma.readingList.create({ data: { userId: learnerId, name: "Weekend reading" } });
  const savedList = await prisma.readingList.create({ data: { userId: learnerId, name: "Saved", isDefault: true } });
  await prisma.readingListItem.createMany({
    data: [
      ...["demo-sleep", "demo-night-train", "demo-farm-robots"].map((articleId) => ({ listId: savedList.id, articleId })),
      ...["demo-tea", "demo-library-bus"].map((articleId) => ({ listId: list.id, articleId })),
    ],
  });
  const series = await prisma.readingSeries.findUniqueOrThrow({ where: { slug: "cities-and-climate" } });
  await prisma.seriesEnrollment.create({ data: { userId: learnerId, seriesId: series.id, nextIndex: 2, startedAt: daysAgo(5) } });
}

async function seedTeacher(): Promise<void> {
  const teacherId = DEMO_USERS.teacher.id;
  await createUser(DEMO_USERS.teacher, "Reader", "C1", ["science", "culture"]);
  await prisma.organization.create({ data: { id: DEMO_ORGANIZATION_ID, name: "Riverside Language School", slug: "riverside-language-school" } });
  await prisma.membership.create({ data: { userId: teacherId, orgId: DEMO_ORGANIZATION_ID, role: "OrgAdmin" } });
  await prisma.classroom.create({ data: { id: DEMO_CLASSROOM_ID, orgId: DEMO_ORGANIZATION_ID, name: "Period 3 · Intermediate English", teacherId } });
  await prisma.classroomMembership.create({ data: { classroomId: DEMO_CLASSROOM_ID, userId: teacherId, role: "Teacher", createdAt: daysAgo(30) } });
  await prisma.classroomJoinCode.create({ data: { classroomId: DEMO_CLASSROOM_ID, code: "BEESHV42", createdById: teacherId } });

  const students = [...DEMO_STUDENTS, { id: DEMO_USERS.learner.id, name: DEMO_USERS.learner.name }];
  for (const student of DEMO_STUDENTS) {
    await prisma.user.create({
      data: {
        id: student.id,
        name: student.name,
        email: `${student.id.replace("demo-student-", "")}@example.com`,
        role: "Reader",
        createdAt: daysAgo(30),
        profile: { create: { englishLevel: "B1", topics: ["science"], completedAt: daysAgo(30) } },
      },
    });
  }
  for (const student of students) {
    await prisma.membership.create({ data: { userId: student.id, orgId: DEMO_ORGANIZATION_ID, role: "Student" } });
    await prisma.classroomMembership.create({ data: { classroomId: DEMO_CLASSROOM_ID, userId: student.id, role: "Student", createdAt: daysAgo(30) } });
  }

  await prisma.assignment.create({
    data: {
      id: DEMO_ASSIGNMENT_ID,
      classroomId: DEMO_CLASSROOM_ID,
      articleId: "demo-bees",
      title: "Teamwork in nature",
      instructions: "Read the article, answer the quiz, and save at least three new words.",
      dueDate: new Date(Date.now() + 3 * DAY_MS),
      points: 10,
      writePrompt: "Describe a time when a group you belonged to solved a problem together.",
      createdAt: daysAgo(2),
    },
  });
  await prisma.assignment.create({
    data: {
      classroomId: DEMO_CLASSROOM_ID,
      articleId: "demo-rooftops",
      title: "Green cities",
      instructions: "Read and be ready to discuss the pros and cons on Friday.",
      dueDate: new Date(Date.now() + 8 * DAY_MS),
      createdAt: daysAgo(1),
    },
  });
  const completions: [string, "COMPLETED" | "IN_PROGRESS" | "ASSIGNED", number | null][] = [
    ["demo-student-sofia", "COMPLETED", 100],
    ["demo-student-kenji", "COMPLETED", 67],
    ["demo-student-amara", "IN_PROGRESS", null],
    ["demo-student-lucas", "ASSIGNED", null],
    [DEMO_USERS.learner.id, "IN_PROGRESS", null],
  ];
  for (const [studentId, status, quizScore] of completions) {
    await prisma.assignmentCompletion.create({
      data: {
        assignmentId: DEMO_ASSIGNMENT_ID,
        studentId,
        status,
        quizScore,
        completionSource: status === "COMPLETED" ? "QUIZ" : null,
        completedAt: status === "COMPLETED" ? daysAgo(1, 18) : null,
      },
    });
  }
  // A guided prompt pinned to a passage, with one reply and one shared piece of evidence.
  const engineers = "Researchers study this kind of teamwork because it may help engineers design buildings that cool themselves without using much electricity.";
  const annotation = await prisma.assignmentAnnotation.create({
    data: {
      assignmentId: DEMO_ASSIGNMENT_ID,
      authorId: teacherId,
      ...(await anchorFor("demo-bees", engineers)),
      prompt: "Why do researchers study the bees? Explain in your own words.",
    },
  });
  await prisma.assignmentAnnotationResponse.createMany({
    data: [
      {
        assignmentId: DEMO_ASSIGNMENT_ID,
        annotationId: annotation.id,
        userId: "demo-student-sofia",
        body: "They want to learn how to keep buildings cool without using a lot of electricity, like the bees do.",
        createdAt: daysAgo(1, 16),
      },
      {
        assignmentId: DEMO_ASSIGNMENT_ID,
        userId: "demo-student-kenji",
        ...(await anchorFor("demo-bees", "No single bee controls this process.")),
        body: "This shows the teamwork — every bee helps, but nobody is in charge.",
        createdAt: daysAgo(1, 17),
      },
    ],
  });

  // Graded quizzes on the assigned article feed the classroom's reading-skill results.
  const questions = await prisma.quizQuestion.findMany({ where: { articleId: "demo-bees" }, orderBy: { question: "asc" } });
  for (const [studentId, wrongIndex] of [["demo-student-sofia", -1], ["demo-student-kenji", 2]] as const) {
    const answers = questions.map((question, questionIndex) => {
      const correct = questionIndex !== wrongIndex;
      return {
        questionId: question.id,
        questionIndex,
        skillTag: question.skillTag,
        selectedIndex: correct ? question.correctIndex : (question.correctIndex + 1) % 4,
        correct,
      };
    });
    const correctCount = answers.filter((answer) => answer.correct).length;
    await prisma.quizAttempt.create({
      data: {
        userId: studentId,
        articleId: "demo-bees",
        correctCount,
        totalQuestions: answers.length,
        scorePct: Math.round((correctCount / answers.length) * 100),
        completedAt: daysAgo(1, 17),
        answers: { create: answers },
      },
    });
  }

  const submissions: [string, string, "SUBMITTED" | "GRADED"][] = [
    ["demo-student-sofia", "Last year my class organised a charity market. I designed the posters, two friends baked cakes, and our teacher helped us find tables. Like the bees, nobody was the boss, but everyone did a small job, and we raised enough money to buy books for the school library.", "GRADED"],
    ["demo-student-kenji", "In my football team we had a problem because we lost many games. The coach asked everyone to suggest one change. We practised passing more and talked more during the games. After a month we started to win again.", "SUBMITTED"],
  ];
  for (const [userId, body, status] of submissions) {
    await prisma.writeSubmission.create({
      data: {
        userId,
        articleId: "demo-bees",
        assignmentId: DEMO_ASSIGNMENT_ID,
        scopeKey: `assignment:${DEMO_ASSIGNMENT_ID}`,
        status,
        body,
        wordCount: body.split(/\s+/).length,
        prompt: "Describe a time when a group you belonged to solved a problem together.",
        submittedAt: daysAgo(1, 17),
        ...(status === "GRADED"
          ? {
              teacherFeedback: "Great comparison with the bees — try adding one sentence about what you learned.",
              rubricScores: { claim: 4, evidence: 3, organization: 4, language: 3 },
              gradedAt: daysAgo(0, 8),
              gradedById: teacherId,
            }
          : {}),
      },
    });
  }

  await prisma.textSet.create({
    data: {
      id: DEMO_TEXT_SET_ID,
      organizationId: DEMO_ORGANIZATION_ID,
      ownerId: teacherId,
      title: "How cities adapt",
      essentialQuestion: "How can cities stay pleasant places to live as the climate changes?",
      description: "A three-text sequence for a two-week unit on urban design.",
      educatorNotes: "Start with the rooftop gardens text; it has the most accessible vocabulary.",
      items: {
        create: [
          { articleId: "demo-rooftops", position: 0, guidingNote: "List three benefits of green roofs." },
          { articleId: "demo-bees", position: 1, guidingNote: "What can engineers learn from bees?" },
          { articleId: "demo-night-train", position: 2, guidingNote: "How does transport affect a city?" },
        ],
      },
    },
  });
}

async function seedAdmin(): Promise<void> {
  await createUser(DEMO_USERS.admin, "Admin", "C2", ["ideas"]);
  await prisma.contentReport.createMany({
    data: [
      { reporterUserId: "demo-student-kenji", articleId: "demo-tea", reason: "WRONG_LEVEL", note: "This felt easier than B1.", createdAt: daysAgo(1) },
      { reporterUserId: DEMO_USERS.learner.id, articleId: "demo-night-train", reason: "EXTRACTION_BROKEN", note: "The last paragraph seems to be missing.", createdAt: daysAgo(3) },
    ],
  });
  await prisma.job.createMany({
    data: [
      { type: "ARTICLE_PROCESS", status: "COMPLETED", payload: { articleId: "demo-bees" }, errorHistory: [], attempts: 1, completedAt: daysAgo(1, 7), createdAt: daysAgo(1, 7) },
      { type: "TTS_GENERATE", status: "COMPLETED", payload: { articleId: "demo-rooftops" }, errorHistory: [], attempts: 1, completedAt: daysAgo(2, 7), createdAt: daysAgo(2, 7) },
      { type: "PUSH_REMINDER", status: "PENDING", payload: {}, errorHistory: [], createdAt: new Date() },
      { type: "ARTICLE_INGEST", status: "FAILED", payload: { url: "https://example.com/readwise-demo/unavailable" }, errorHistory: [{ at: daysAgo(0, 6).toISOString(), code: "fetch_failed" }], attempts: 2, lastError: "fetch_failed", failedAt: daysAgo(0, 6), createdAt: daysAgo(0, 6) },
    ],
  });
  await seedErrorGroups();
  await seedAnalyticsEvents();
  // A worker that has just reported in, for the Operations page.
  await prisma.workerHeartbeat.create({
    data: { id: "demo-worker", hostname: "worker-1", release: "0.1.0", startedAt: daysAgo(1, 6), lastBeatAt: new Date(), lastJobAt: new Date(), jobsCompleted: 42, jobsFailed: 1 },
  });
  await prisma.accountInvitation.create({
    data: {
      email: "new.teacher@example.com",
      normalizedEmail: "new.teacher@example.com",
      activeForEmail: "new.teacher@example.com",
      tokenHash: `demo-invitation-${randomUUID()}`,
      invitedById: DEMO_USERS.admin.id,
      expiresAt: new Date(Date.now() + 7 * DAY_MS),
    },
  });
}

/** A few captured-error groups with hourly counts and sample occurrences for the Errors page. */
async function seedErrorGroups(): Promise<void> {
  const HOUR_MS = 3_600_000;
  const groups = [
    { id: "demo-error-render", name: "TypeError", message: "render_error", source: "server", severity: "error", route: "/read/[id]", status: "OPEN" as const, release: "0.1.0", hours: [1, 2, 5, 30, 50], counts: [3, 6, 1, 2, 1] },
    { id: "demo-error-ai", name: "AbortError", message: "ai_timeout", source: "worker", severity: "warning", route: null, status: "OPEN" as const, release: "0.0.9", hours: [3, 8, 26, 70], counts: [1, 2, 1, 3] },
    { id: "demo-error-client", name: "Error", message: "client_error", source: "client", severity: "error", route: "/dashboard", status: "RESOLVED" as const, release: "0.0.9", hours: [20, 120], counts: [1, 2] },
  ];
  for (const group of groups) {
    const seenAt = group.hours.map((hoursAgo) => new Date(Math.floor((Date.now() - hoursAgo * HOUR_MS) / HOUR_MS) * HOUR_MS + 17 * 60_000));
    await prisma.errorGroup.create({
      data: {
        id: group.id,
        fingerprint: `${group.name}|${group.message}|at demo`,
        name: group.name,
        message: group.message,
        source: group.source,
        severity: group.severity,
        topFrame: "at demo (page.tsx:12:7)",
        lastRoute: group.route,
        status: group.status,
        count: group.counts.reduce((sum, count) => sum + count, 0),
        firstSeenAt: seenAt.at(-1)!,
        lastSeenAt: seenAt[0]!,
        firstRelease: group.release,
        lastRelease: "0.1.0",
        resolvedAt: group.status === "RESOLVED" ? daysAgo(0, 8) : null,
        hours: { create: seenAt.map((at, index) => ({ hour: new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS), count: group.counts[index]! })) },
        occurrences: {
          create: seenAt.slice(0, 3).map((occurredAt) => ({
            occurredAt,
            requestId: randomUUID(),
            release: "0.1.0",
            route: group.route,
            source: group.source,
            severity: group.severity,
            extra: group.source === "worker" ? { jobType: "ARTICLE_PROCESS" } : { digest: "2417730561" },
          })),
        },
      },
    });
  }
}

/** A few weeks of product events from web and app learners, for the Analytics page. */
async function seedAnalyticsEvents(): Promise<void> {
  const learners: { userId: string; client: string; days: number[] }[] = [
    { userId: DEMO_USERS.learner.id, client: "web", days: [1, 2, 3, 5, 8, 9, 12] },
    { userId: "demo-student-kenji", client: "android", days: [1, 2, 4, 6, 9] },
    { userId: "demo-student-sofia", client: "ios", days: [2, 3, 7] },
    { userId: "demo-student-amara", client: "web", days: [4, 11] },
    { userId: "demo-student-lucas", client: "android", days: [3] },
  ];
  const articles = ["demo-bees", "demo-tea", "demo-night-train", "demo-rooftops"];
  const data: { type: string; userId: string; client: string; articleId?: string; occurredAt: Date }[] = [];
  for (const { userId, client, days } of learners) {
    data.push({ type: "onboarding_complete", userId, client, occurredAt: daysAgo(days.at(-1)! + 1, 8) });
    days.forEach((day, index) => {
      const articleId = articles[index % articles.length]!;
      const at = (hour: number) => daysAgo(day, hour);
      data.push({ type: "article_view", userId, client, articleId, occurredAt: at(9) });
      data.push({ type: "lookup", userId, client, articleId, occurredAt: at(10) });
      if (index % 2 === 1 || client === "ios") data.push({ type: "progress_complete", userId, client, articleId, occurredAt: at(11) });
      if (index % 2 === 0) data.push({ type: "save_word", userId, client, articleId, occurredAt: at(10) });
      if (index % 3 === 0) data.push({ type: "translation_use", userId, client, articleId, occurredAt: at(11) });
      if (client !== "web" || index % 2 === 1) data.push({ type: "quiz_complete", userId, client, articleId, occurredAt: at(12) });
      if (index > 0) data.push({ type: "study_review", userId, client, occurredAt: at(18) });
      if (index === 1) data.push({ type: "tutor_use", userId, client, articleId, occurredAt: at(13) });
    });
  }
  await prisma.analyticsEvent.createMany({ data: data.map((event) => ({ ...event, properties: {} })) });
}

async function seedNewcomer(): Promise<void> {
  const { id, name, email } = DEMO_USERS.newcomer;
  await prisma.user.create({
    data: { id, name, email, emailVerified: new Date(), role: "Reader", passwordCredential: { create: { passwordHash: await hashPassword(DEMO_PASSWORD) } } },
  });
}

/** Resets the isolated E2E database and seeds the full demo dataset. */
export async function seedUserGuideData(): Promise<void> {
  await resetE2eDatabase();
  await seedArticles();
  await seedLearner();
  await seedTeacher();
  await seedAdmin();
  await seedNewcomer();
}

/** Creates a database session for a demo user so a browser context can skip the sign-in form. */
export async function createDemoSession(userId: string): Promise<{ sessionToken: string; expires: Date }> {
  const sessionToken = `demo-session-${randomUUID()}`;
  const expires = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.session.create({ data: { userId, sessionToken, expires } });
  return { sessionToken, expires };
}

/**
 * Marks the user's Today reading done (or not done again), so the Today page
 * offers the reflection bonus. The learner's Today article is the demo reader
 * article, where they have highlights.
 */
export async function setTodayReadingDone(userId: string, done: boolean): Promise<void> {
  await prisma.todaySession.updateMany({ where: { userId }, data: { readingCompletedAt: done ? new Date() : null } });
}
