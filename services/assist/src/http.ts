import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

export type Claims = { sub: string; email: string; name: string; campus: string };
export type Route = (
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
  claims: Claims,
) => Promise<APIGatewayProxyStructuredResultV2>;
export type ErrorExtra = { fields?: Record<string, string>; current?: Record<string, unknown> };

// Red-phase stubs: the shapes only, so the six cases fail on their assertions.
export function errorBody(
  _code: string,
  _message: string,
  _requestId: string,
  _extra?: ErrorExtra,
): { error: { code: string; message: string; requestId: string } & ErrorExtra } {
  return { error: { code: '', message: '', requestId: '' } };
}

export const notImplemented: Route = async () => ({ statusCode: 200, body: '{}' });

export function createHandler(
  _routes: Record<string, Route>,
): (event: APIGatewayProxyEventV2WithJWTAuthorizer) => Promise<APIGatewayProxyStructuredResultV2> {
  return async () => ({ statusCode: 200, body: '{}' });
}
