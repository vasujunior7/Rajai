import { useLocation } from 'react-router';

import { Screen } from '../components/Screen';
import { readRepost } from '../post/check';
import { DUE, PostForm } from '../post/PostForm';
import { usePostForm } from '../post/usePostForm';
import { SentenceBox } from '../sentence/SentenceBox';
import { useSentenceMarks } from '../sentence/useSentenceMarks';

/** `/post`: say what you need, where it is and what you will pay, and the job is on the board. */
export function Component() {
  const repost = readRepost(useLocation().state);
  const form = usePostForm(repost);
  const { marked, mark } = useSentenceMarks();
  return (
    <Screen title="Post a job">
      <SentenceBox deadlines={DUE} onFill={(patch) => { form.fill(patch); mark(patch); }} />
      <PostForm form={form} marked={marked} />
    </Screen>
  );
}
