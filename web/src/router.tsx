import { createBrowserRouter, type RouteObject } from 'react-router';

import { Shell, ShellLoading } from './components/Shell';
import { NotFound } from './routes/NotFound';

// Each route is one file that exports `Component`, and its code loads when the route opens.
const routes: RouteObject[] = [
  { path: '/', lazy: async () => ({ Component: (await import('./routes/Feed')).Component }) },
  { path: '/post', lazy: async () => ({ Component: (await import('./routes/Post')).Component }) },
  { path: '/jobs/:id', lazy: async () => ({ Component: (await import('./routes/Job')).Component }) },
  { path: '/mine', lazy: async () => ({ Component: (await import('./routes/Mine')).Component }) },
];

// The kit is a page for the people who build the app. A production build has no such route.
if (import.meta.env.DEV) {
  routes.push({ path: '/dev/kit', lazy: async () => ({ Component: (await import('./dev/Kit')).Component }) });
}

export const createAppRouter = () =>
  createBrowserRouter([{ Component: Shell, HydrateFallback: ShellLoading, children: [...routes, { path: '*', Component: NotFound }] }]);
