// Reads of one CloudFormation stack. Each function returns named fields only.

import { aws } from './aws.mjs';
import { stackName } from './guards.mjs';

function unreadable(what) {
  const error = new Error(`CloudFormation answered without ${what}`);
  error.name = 'StackUnreadable';
  return error;
}

// undefined when the stack does not exist. Every other failure throws, because
// "no stack" lets a deploy create one.
export async function stack(stage) {
  let answer;
  try {
    answer = await aws(['cloudformation', 'describe-stacks', '--stack-name', stackName(stage)]);
  } catch (error) {
    if (error.name === 'ValidationError' && /does not exist/.test(error.message)) return undefined;
    throw error;
  }
  const found = answer?.Stacks?.[0];
  if (typeof found?.StackStatus !== 'string') throw unreadable('a stack status');
  return {
    status: found.StackStatus,
    outputs: Object.fromEntries((found.Outputs ?? []).map((o) => [o.OutputKey, o.OutputValue])),
    params: Object.fromEntries((found.Parameters ?? []).map((p) => [p.ParameterKey, p.ParameterValue])),
  };
}

// Logical id to { physicalId, type }.
export async function stackResources(stage) {
  const answer = await aws(['cloudformation', 'list-stack-resources', '--stack-name', stackName(stage)]);
  if (!Array.isArray(answer?.StackResourceSummaries)) throw unreadable('a resource list');
  return Object.fromEntries(
    answer.StackResourceSummaries.map((r) => [r.LogicalResourceId, { physicalId: r.PhysicalResourceId, type: r.ResourceType }]),
  );
}

// The newest events first, at most `limit` of them.
export async function stackEvents(stage, limit = 200) {
  const answer = await aws([
    'cloudformation', 'describe-stack-events', '--stack-name', stackName(stage), '--max-items', String(limit),
  ]);
  if (!Array.isArray(answer?.StackEvents)) throw unreadable('an event list');
  return answer.StackEvents.map((e) => ({
    id: e.EventId,
    at: e.Timestamp,
    logicalId: e.LogicalResourceId,
    type: e.ResourceType,
    status: e.ResourceStatus,
    reason: e.ResourceStatusReason ?? '',
  }));
}
