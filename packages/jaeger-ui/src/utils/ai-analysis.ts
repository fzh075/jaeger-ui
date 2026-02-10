// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { stringify as logfmtStringify } from 'logfmt/lib/stringify';
import dayjs from 'dayjs';

import { IAttribute, AttributeValue, IEvent, IOtelSpan, IOtelTrace } from '../types/otel';
import {
  IParsedQuery,
  ISpanClassification,
  ISpanData,
  ISpanEventData,
  ISpanExplainResponse,
} from '../types/ai-analysis';
import { formatDuration } from '../utils/date';
import spanAncestorIds from './span-ancestor-ids';

export type ISearchFormPatch = Partial<{
  service: string;
  operation: string;
  lookback: string;
  startDate: string;
  startDateTime: string;
  endDate: string;
  endDateTime: string;
  tags: string;
  minDuration: string;
  maxDuration: string;
  resultsLimit: string;
}>;

function coerceRecordToStringMap(input: Record<string, string> | undefined): Record<string, string> {
  if (!input) return {};
  return Object.keys(input).reduce(
    (acc, key) => {
      const value = input[key];
      if (key) acc[key] = String(value);
      return acc;
    },
    {} as Record<string, string>
  );
}

function normalizeCustomTimeToFormFields(timeRaw: string): { date: string; clock: string } | null {
  const parsed = dayjs(timeRaw);
  if (!parsed.isValid()) {
    return null;
  }
  return {
    date: parsed.format('YYYY-MM-DD'),
    clock: parsed.format('HH:mm'),
  };
}

function attributeValueToString(value: AttributeValue): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Uint8Array) return Array.from(value).join(',');
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function attributesToMap(attributes: ReadonlyArray<IAttribute> | undefined): Record<string, string> {
  if (!attributes || !attributes.length) return {};
  return attributes.reduce(
    (acc, attr) => {
      acc[attr.key] = attributeValueToString(attr.value);
      return acc;
    },
    {} as Record<string, string>
  );
}

export function mapParsedQueryToSearchFormPatch(parsed: IParsedQuery): ISearchFormPatch {
  const patch: ISearchFormPatch = {};
  const legacySpanName = (parsed as IParsedQuery & { span_name?: string }).span_name;
  const operationName = parsed.operation_name || legacySpanName;

  if (parsed.service_name) patch.service = parsed.service_name;
  if (operationName) patch.operation = operationName;
  if (parsed.lookback) patch.lookback = parsed.lookback;
  if (parsed.duration_min) patch.minDuration = parsed.duration_min;
  if (parsed.duration_max) patch.maxDuration = parsed.duration_max;
  if (parsed.limit && parsed.limit > 0) patch.resultsLimit = String(parsed.limit);

  if (parsed.lookback === 'custom') {
    const start = parsed.start_time_min ? normalizeCustomTimeToFormFields(parsed.start_time_min) : null;
    const end = parsed.start_time_max ? normalizeCustomTimeToFormFields(parsed.start_time_max) : null;
    if (start && end) {
      patch.startDate = start.date;
      patch.startDateTime = start.clock;
      patch.endDate = end.date;
      patch.endDateTime = end.clock;
    }
  }

  const tagsData = coerceRecordToStringMap(parsed.tags);
  if (Object.keys(tagsData).length) {
    try {
      patch.tags = logfmtStringify(tagsData);
    } catch {
      // Ignore malformed tag payloads from model output and keep current form value.
    }
  }

  return patch;
}

export function spanEventToAIEvent(event: IEvent): ISpanEventData {
  return {
    name: event.name,
    timestamp: String(event.timestamp),
    tags: attributesToMap(event.attributes),
  };
}

export function spanToAISpanData(span: IOtelSpan): ISpanData {
  return {
    trace_id: span.traceID,
    span_id: span.spanID,
    service_name: span.resource.serviceName,
    operation_name: span.name,
    duration: formatDuration(span.duration),
    status: span.status.code,
    status_message: span.status.message,
    tags: attributesToMap(span.attributes),
    events: (span.events || []).map(spanEventToAIEvent),
    parent_span_id: span.parentSpanID,
    children: span.childSpans.length,
  };
}

export function extractJSONText(rawText: string): string {
  const text = rawText.trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return text.slice(start, end + 1);
  }
  return text;
}

export function parseStreamedExplainResponse(rawText: string): ISpanExplainResponse {
  const jsonText = extractJSONText(rawText);
  try {
    const parsed = JSON.parse(jsonText) as Partial<ISpanExplainResponse>;
    return {
      explanation: parsed.explanation || rawText.trim(),
      summary: parsed.summary,
      possible_causes: parsed.possible_causes,
      suggestions: parsed.suggestions,
    };
  } catch {
    return {
      explanation: rawText.trim(),
    };
  }
}

export function classificationsToHiddenSpanIDs(
  trace: IOtelTrace,
  classifications: Record<string, ISpanClassification>
): Set<string> {
  const hidden = new Set<string>();
  trace.spans.forEach(span => {
    if (classifications[span.spanID]?.is_noise) {
      hidden.add(span.spanID);
    }
  });

  // Keep ancestors of visible spans to avoid breaking the tree context.
  trace.spans.forEach(span => {
    if (!hidden.has(span.spanID)) {
      spanAncestorIds(span).forEach(ancestorID => hidden.delete(ancestorID));
    }
  });
  return hidden;
}
