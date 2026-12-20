import type { Job } from '@oddjobs/contracts';

import { Button } from '../../components/Button';
import { rupees } from '../../lib/format';
import { useWords } from '../../lib/words';
import { openLog } from './log';

/** The text that goes to a chat. It names only what the board already shows: never the exact door. */
export function shareText(job: Pick<Job, 'title' | 'pickup' | 'dropArea' | 'listedPrice'>): string {
  return `${rupees(job.listedPrice)} · ${job.title} · ${job.pickup} to ${job.dropArea}. Claim it on Rajai:`;
}

export const jobLink = (jobId: string, origin: string) => `${origin}/jobs/${jobId}`;

export const whatsappLink = (text: string, url: string) => `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;

/**
 * Sends an open job to a hostel group. A phone with a share sheet opens it; any other browser opens WhatsApp
 * with the text ready. A person who closes the share sheet has not failed, so nothing is shown for that.
 */
export function ShareJob({ job }: { job: Job }) {
  const text = shareText(job);
  const url = jobLink(job.jobId, window.location.origin);
  const canShare = typeof navigator.share === 'function';
  const w = useWords();

  const share = async () => {
    openLog({ event: 'job.shared', jobId: job.jobId, via: 'sheet' });
    try {
      await navigator.share({ title: job.title, text, url });
    } catch {
      // The person closed the sheet.
    }
  };

  return (
    <div className="rj-open__actions rj-share">
      {canShare ? (
        <Button kind="secondary" block onClick={() => void share()}>
          {w.shareSheet}
        </Button>
      ) : (
        <a
          className="rj-btn rj-btn--secondary rj-btn--block"
          href={whatsappLink(text, url)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => openLog({ event: 'job.shared', jobId: job.jobId, via: 'whatsapp' })}
        >
          {w.shareWhatsApp}
        </a>
      )}
    </div>
  );
}
