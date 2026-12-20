import { Screen } from '../components/Screen';
import { PostForm } from '../post/PostForm';
import { usePostForm } from '../post/usePostForm';

/** `/post`: say what you need, where it is and what you will pay, and the job is on the board. */
export function Component() {
  const form = usePostForm();
  return (
    <Screen title="Post a job">
      <PostForm form={form} />
    </Screen>
  );
}
