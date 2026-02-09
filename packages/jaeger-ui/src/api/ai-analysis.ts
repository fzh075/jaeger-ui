// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import prefixUrl from '../utils/prefix-url';
import {
  IApiEnvelope,
  IAICapabilities,
  IClassifyRequest,
  IClassifyResponse,
  INLSearchRequest,
  INLSearchResponse,
  ISpanExplainRequest,
  ISpanExplainResponse,
} from '../types/ai-analysis';
import { getJSON, streamSSE, StreamHandlers } from './jaeger';

export const AI_ANALYSIS_ROOT = prefixUrl('/api/ai-analysis/');

function unwrapApiEnvelope<T>(payload: IApiEnvelope<T> | T): T {
  if (payload && typeof payload === 'object' && 'data' in (payload as IApiEnvelope<T>)) {
    return (payload as IApiEnvelope<T>).data;
  }
  return payload as T;
}

const AIAnalysisAPI = {
  fetchAICapabilities(): Promise<IAICapabilities> {
    return getJSON(`${AI_ANALYSIS_ROOT}capabilities`).then((payload: IApiEnvelope<IAICapabilities>) =>
      unwrapApiEnvelope(payload)
    );
  },
  parseNLSearch(payload: INLSearchRequest): Promise<INLSearchResponse> {
    return getJSON(`${AI_ANALYSIS_ROOT}nl-search/parse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }).then((response: IApiEnvelope<INLSearchResponse>) => unwrapApiEnvelope(response));
  },
  explainSpan(payload: ISpanExplainRequest): Promise<ISpanExplainResponse> {
    return getJSON(`${AI_ANALYSIS_ROOT}spans/explain`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }).then((response: IApiEnvelope<ISpanExplainResponse>) => unwrapApiEnvelope(response));
  },
  explainSpanStream(
    payload: ISpanExplainRequest,
    handlers: StreamHandlers,
    signal?: AbortSignal
  ): Promise<void> {
    return streamSSE(`${AI_ANALYSIS_ROOT}spans/explain`, JSON.stringify(payload), handlers, signal);
  },
  classifySpans(payload: IClassifyRequest): Promise<IClassifyResponse> {
    return getJSON(`${AI_ANALYSIS_ROOT}spans/classify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }).then((response: IApiEnvelope<IClassifyResponse>) => unwrapApiEnvelope(response));
  },
};

export default AIAnalysisAPI;
