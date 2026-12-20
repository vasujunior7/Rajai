/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The base address of the API (section 5.8). */
  readonly VITE_API_URL: string;
  readonly VITE_USER_POOL_ID: string;
  readonly VITE_USER_POOL_CLIENT_ID: string;
  readonly VITE_REGION: string;
  /** `mock` under `npm run dev:mock`. A production build ignores it. */
  readonly VITE_AUTH_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
