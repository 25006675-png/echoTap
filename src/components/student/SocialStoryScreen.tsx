import { useEffect, useRef, useState } from 'react';
import type { Language } from '../../types/echotap';
import { HomeButton } from './HomeButton';
import { LanguageToggle } from './LanguageToggle';

const trainStory = [
  {
    imageDescription: 'A student holds up a Touch ’n Go card beside their teacher at the station.',
    bm: 'Sediakan kad Touch ’n Go.',
    zh: '准备好 Touch ’n Go 卡。',
  },
  {
    imageDescription: 'The student taps the card on the reader at the gate.',
    bm: 'Sentuh kad pada pembaca.',
    zh: '把卡贴一下读卡器。',
  },
  {
    imageDescription: 'The student and teacher wait behind the yellow line as the train arrives.',
    bm: 'Tunggu di belakang garisan kuning.',
    zh: '在黄线后面等。',
  },
  {
    imageDescription: 'Inside the train, the student points out a seat to an older passenger.',
    bm: 'Mari beri tempat duduk kepada pak cik.',
    zh: '我们把座位让给这位叔叔吧。',
  },
  {
    imageDescription: 'The student points to the route display inside the train.',
    bm: 'Lihat nama stesen pada skrin.',
    zh: '看看屏幕上的站名。',
  },
  {
    imageDescription: 'The student and teacher step out together onto the platform.',
    bm: 'Bila pintu terbuka, kita turun bersama.',
    zh: '车门开了，我们一起下车。',
  },
];

const snackStory = [
  {
    imageDescription: 'A student and teacher wait behind another student at the canteen counter.',
    bm: 'Beratur dan tunggu giliran.',
    zh: '排队等轮到你。',
  },
  {
    imageDescription: 'The student points to the bun they want.',
    bm: 'Tunjuk makanan yang kamu mahu.',
    zh: '指一指你想要的小吃。',
  },
  {
    imageDescription: 'The student gives a coin to the canteen seller.',
    bm: 'Beri duit kepada penjual.',
    zh: '把钱交给店员。',
  },
  {
    imageDescription: 'The canteen seller hands the student a bag with a bun inside.',
    bm: 'Ucap atau guna kad “Terima kasih”.',
    zh: '说“谢谢”，也可以用卡片表达。',
  },
];

const restroomSigns = [
  {
    id: 'boy',
    figure: 'M8 8h8l2.6 9-2 .6-2.1-6.8V27h-2.2v-9h-.6v9H9.5V10.8l-2.1 6.8-2-.6Z',
    en: 'Boy',
    bm: 'Lelaki',
    zh: '男',
  },
  {
    id: 'girl',
    figure: 'M9 8h6l3.4 8.6-1.9.8-2.4-6 2.7 9h-2.9V27h-1.7v-6.6h-.6V27H9.9v-6.6H7l2.9-9-2.4 6-1.9-.8Z',
    en: 'Girl',
    bm: 'Perempuan',
    zh: '女',
  },
];

const toiletStory = [
  {
    imageDescription: 'The student shows their teacher a picture card with a toilet on it.',
    bm: 'Beritahu guru kamu perlu ke tandas.',
    zh: '告诉老师你想上厕所。',
  },
  {
    imageDescription: 'The teacher points to the restroom sign in the hallway.',
    bm: 'Cari tanda tandas.',
    zh: '找一找厕所标志。',
    signs: restroomSigns,
  },
  {
    imageDescription: 'The student washes their hands with soap at the sink.',
    bm: 'Basuh tangan dengan sabun.',
    zh: '用肥皂洗手。',
  },
  {
    imageDescription: 'The student dries their hands with a paper towel.',
    bm: 'Keringkan tangan.',
    zh: '把手擦干。',
  },
];

interface StoryStep {
  imageDescription: string;
  bm: string;
  zh: string;
  signs?: typeof restroomSigns;
}

interface Story {
  id: string;
  title: string;
  artwork: string;
  steps: StoryStep[];
}

const stories: Story[] = [
  {
    id: 'train',
    title: 'Taking the train',
    artwork: '/stories/train-journey.png',
    steps: trainStory,
  },
  {
    id: 'snack',
    title: 'Buying a snack',
    artwork: '/stories/canteen-snack.webp',
    steps: snackStory,
  },
  {
    id: 'toilet',
    title: 'Going to the toilet',
    artwork: '/stories/going-to-the-toilet.webp',
    steps: toiletStory,
  },
];

function StoryPicture({ story, index = 0, thumbnail = false }: {
  story: Story;
  index?: number;
  thumbnail?: boolean;
}) {
  const rows = Math.ceil(story.steps.length / 2);
  const verticalPosition = Math.floor(index / 2) * 100 / Math.max(rows - 1, 1);
  return (
    <span
      className={thumbnail ? 'story-thumbnail' : 'story-picture'}
      role={thumbnail ? undefined : 'img'}
      aria-hidden={thumbnail || undefined}
      aria-label={thumbnail ? undefined : story.steps[index].imageDescription}
      style={{
        backgroundImage: `url(${story.artwork})`,
        backgroundPosition: `${index % 2 * 100}% ${verticalPosition}%`,
        backgroundSize: `200% ${rows * 100}%`,
      }}
    />
  );
}

interface Props {
  initialLanguage: Language;
  onHome: () => void;
}

export function SocialStoryScreen({ initialLanguage, onHome }: Props) {
  const [selectedStory, setSelectedStory] = useState<Story | null>(null);
  const [index, setIndex] = useState(0);
  const [lang, setLang] = useState(initialLanguage);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [selectedStory]);

  const step = selectedStory?.steps[index];
  const lastStep = selectedStory && index === selectedStory.steps.length - 1;
  const storyLanguage = lang === 'bm' ? 'ms' : 'zh-Hans';

  return (
    <main className="et-screen story-screen">
      <header className="story-header">
        {selectedStory ? (
          <button type="button" className="home-chip" onClick={() => setSelectedStory(null)}>Stories</button>
        ) : <HomeButton onHome={onHome} />}
        <h1 tabIndex={-1} ref={headingRef}>{selectedStory?.title ?? 'Social Stories'}</h1>
        {selectedStory && <HomeButton onHome={onHome} iconOnly />}
      </header>
      {selectedStory && step ? (
        <>
          <LanguageToggle lang={lang} theme="blue" onChange={setLang} />
          <StoryPicture story={selectedStory} index={index} />
          {step.signs && (
            <ul className="story-signs" role="list" aria-label={lang === 'bm' ? 'Tanda tandas' : '厕所标志'} lang={storyLanguage}>
              {step.signs.map(({ id, figure, ...labels }) => (
                <li key={id}>
                  <svg aria-hidden="true" viewBox="0 0 24 28" width="44" height="52" fill="currentColor">
                    <circle cx="12" cy="4.5" r="2.4" />
                    <path d={figure} />
                  </svg>
                  <strong className="story-sign-name" lang="en">{labels.en}</strong>
                  <span className="story-sign-text">
                    <span lang="ms">{labels.bm}</span>
                    <span lang="zh-Hans">{labels.zh}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="story-dialogue">
            <span className="story-portrait">
              <img src="/stories/teacher-portrait.webp" alt="" width={64} height={64} />
              <span className="story-portrait-label" aria-hidden="true">Teacher</span>
            </span>
            <p className="story-bubble" lang={storyLanguage} aria-live="polite" aria-atomic="true">
              <span className="story-speaker">{lang === 'bm' ? 'Guru. ' : '老师。'}</span>
              {step[lang]}
            </p>
          </div>
          <nav className="story-controls" aria-label="Story steps">
            <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</button>
            <span aria-live="polite">Step {index + 1} of {selectedStory.steps.length}</span>
            <button
              type="button"
              className="story-next"
              onClick={() => lastStep ? setSelectedStory(null) : setIndex(index + 1)}
            >
              {lastStep ? 'Done' : 'Next'}
            </button>
          </nav>
        </>
      ) : (
        <div className="story-choices">
          {stories.map((story) => (
            <button
              key={story.id}
              type="button"
              className="mode-card stories"
              onClick={() => {
                setIndex(0);
                setSelectedStory(story);
              }}
            >
              <StoryPicture story={story} thumbnail />
              <span className="mode-title">{story.title}</span>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
