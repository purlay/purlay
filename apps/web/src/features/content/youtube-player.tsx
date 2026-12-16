import { useState } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';

// webLinksOf already restricts candidates to public HTTPS links. Only carry the video ID into the frame.
export const youtubeVideoId = (href: string): string | null => {
  const { hostname, pathname, searchParams } = new URL(href);
  let id: string | null;
  if (hostname === 'youtu.be') {
    id = pathname.slice(1);
  } else if (
    ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(hostname)
  ) {
    id =
      pathname === '/watch'
        ? searchParams.get('v')
        : (/^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(pathname)?.[1] ?? null);
  } else {
    return null;
  }
  return id !== null && /^[\w-]{11}$/.test(id) ? id : null;
};

const VIDEO_ASPECT_RATIO = '16 / 9';

export const YouTubePlayer = ({ id }: { readonly id: string }): React.JSX.Element => {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);
  return (
    <div className="flex flex-col gap-2 px-3 pb-2">
      {open && (
        <iframe
          className="w-full rounded-row"
          style={{ aspectRatio: VIDEO_ASPECT_RATIO }}
          title={t('message.youtube.player')}
          src={`https://www.youtube-nocookie.com/embed/${id}`}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="encrypted-media; picture-in-picture; fullscreen"
        />
      )}
      <Button
        variant="ghost"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {open ? t('message.youtube.close') : t('message.youtube.show')}
      </Button>
    </div>
  );
};
