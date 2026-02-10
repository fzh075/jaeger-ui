// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import traceGenerator from '../demo/trace-generators';
import transformTraceData from '../model/transform-trace-data';
import { ISpanClassification } from '../types/ai-analysis';
import spanAncestorIds from './span-ancestor-ids';
import {
  classificationsToHiddenSpanIDs,
  mapParsedQueryToSearchFormPatch,
  parseStreamedExplainResponse,
  spanToAISpanData,
} from './ai-analysis';

describe('mapParsedQueryToSearchFormPatch()', () => {
  it('maps parsed fields to search form fields', () => {
    const patch = mapParsedQueryToSearchFormPatch({
      service_name: 'payment-service',
      operation_name: 'POST /checkout',
      duration_min: '2s',
      duration_max: '8s',
      lookback: '1h',
      limit: 50,
      tags: {
        error: 'true',
        'http.status_code': '500',
      },
    });

    expect(patch.service).toBe('payment-service');
    expect(patch.operation).toBe('POST /checkout');
    expect(patch.minDuration).toBe('2s');
    expect(patch.maxDuration).toBe('8s');
    expect(patch.lookback).toBe('1h');
    expect(patch.resultsLimit).toBe('50');
    expect(patch.tags).toContain('error=true');
    expect(patch.tags).toContain('http.status_code=500');
  });

  it('maps custom time range to form date and time fields', () => {
    const patch = mapParsedQueryToSearchFormPatch({
      lookback: 'custom',
      start_time_min: '2026-02-01T00:00:00Z',
      start_time_max: '2026-02-01T01:30:00Z',
    });

    expect(patch.lookback).toBe('custom');
    expect(patch.startDate).toBeTruthy();
    expect(patch.startDateTime).toBeTruthy();
    expect(patch.endDate).toBeTruthy();
    expect(patch.endDateTime).toBeTruthy();
  });

  it('supports legacy span_name field for backward compatibility', () => {
    const patch = mapParsedQueryToSearchFormPatch({
      span_name: 'POST /legacy',
    } as unknown as Parameters<typeof mapParsedQueryToSearchFormPatch>[0]);

    expect(patch.operation).toBe('POST /legacy');
  });
});

describe('parseStreamedExplainResponse()', () => {
  it('parses structured JSON response from stream text', () => {
    const response = parseStreamedExplainResponse(
      '{"summary":"slow query","explanation":"query took 3s","possible_causes":["missing index"],"suggestions":["add index"]}'
    );

    expect(response.summary).toBe('slow query');
    expect(response.explanation).toBe('query took 3s');
    expect(response.possible_causes).toEqual(['missing index']);
    expect(response.suggestions).toEqual(['add index']);
  });

  it('falls back to plain explanation when stream is not JSON', () => {
    const response = parseStreamedExplainResponse('This span is slow because of DB lock contention.');
    expect(response.explanation).toBe('This span is slow because of DB lock contention.');
  });
});

describe('spanToAISpanData()', () => {
  it('converts OTEL span into AI payload shape', () => {
    const transformed = transformTraceData(traceGenerator.trace({ numberOfSpans: 3 }));
    if (!transformed) throw new Error('transformed trace should be available');
    const trace = transformed.asOtelTrace();
    if (!trace) throw new Error('trace should be available');
    const span = trace.spans[0];
    const data = spanToAISpanData(span);

    expect(data.trace_id).toBe(span.traceID);
    expect(data.span_id).toBe(span.spanID);
    expect(data.service_name).toBe(span.resource.serviceName);
    expect(data.operation_name).toBe(span.name);
    expect(data.status).toBe(span.status.code);
    expect(data.children).toBe(span.childSpans.length);
  });
});

describe('classificationsToHiddenSpanIDs()', () => {
  it('keeps ancestors of visible spans', () => {
    const transformed = transformTraceData(traceGenerator.trace({ numberOfSpans: 8 }));
    if (!transformed) throw new Error('transformed trace should be available');
    const trace = transformed.asOtelTrace();
    if (!trace) throw new Error('trace should be available');
    const targetSpan = trace.spans[trace.spans.length - 1];
    const classifications = trace.spans.reduce(
      (acc, span) => {
        acc[span.spanID] = {
          category: 'infrastructure',
          is_noise: true,
          importance: 0.1,
        };
        return acc;
      },
      {} as Record<string, ISpanClassification>
    );
    classifications[targetSpan.spanID] = {
      category: 'business',
      is_noise: false,
      importance: 0.9,
    };

    const hiddenSpanIDs = classificationsToHiddenSpanIDs(trace, classifications);
    spanAncestorIds(targetSpan).forEach(ancestorID => {
      expect(hiddenSpanIDs.has(ancestorID)).toBe(false);
    });
  });
});
