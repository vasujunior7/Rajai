/** The parts of an API Gateway HTTP API (payload v2) event that this service reads. */
export interface ApiEvent {
  rawPath: string;
  body?: string;
  isBase64Encoded?: boolean;
  queryStringParameters?: Record<string, string | undefined>;
  requestContext: {
    requestId: string;
    http: { method: string };
    authorizer?: { jwt?: { claims?: Record<string, unknown> } };
  };
}
