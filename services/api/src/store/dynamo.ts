import type { Offer } from '@oddjobs/contracts';
import type { Mine, Store, StoredJob } from './store';

const notBuilt = () => new Error('dynamo store: not built');

/** The store on the `Table` of `infra/template.yaml`, with the keys of section 5.6. */
export class DynamoStore implements Store {
  constructor(readonly tableName: string) {}

  async createJob(): Promise<void> {
    throw notBuilt();
  }

  async getJob(): Promise<StoredJob | undefined> {
    throw notBuilt();
  }

  async getJobWithOffers(): Promise<{ stored: StoredJob; offers: Offer[] } | undefined> {
    throw notBuilt();
  }

  async getOffer(): Promise<Offer | undefined> {
    throw notBuilt();
  }

  async feedPage(): Promise<{ jobs: StoredJob[]; nextCursor?: string }> {
    throw notBuilt();
  }

  async mine(): Promise<Mine> {
    throw notBuilt();
  }

  async writeJob(): Promise<'ok' | 'conflict'> {
    throw notBuilt();
  }

  async createOffer(): Promise<'ok' | 'exists' | 'job_not_open'> {
    throw notBuilt();
  }

  async writeOffer(): Promise<'ok' | 'conflict'> {
    throw notBuilt();
  }

  async writeJobAndOffer(): Promise<'ok' | 'job_conflict' | 'offer_conflict'> {
    throw notBuilt();
  }
}
