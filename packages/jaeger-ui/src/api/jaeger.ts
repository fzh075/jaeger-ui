// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import fetch from 'isomorphic-fetch';
import dayjs from 'dayjs';
import _duration from 'dayjs/plugin/duration';
import queryString from 'query-string';

import getConfig from '../utils/config/get-config';
import prefixUrl from '../utils/prefix-url';
import {
  IApiEnvelope,
  IAICapabilities,
  IClassifyRequest,
  IClassifyResponse,
  INLSearchRequest,
  INLSearchResponse,
  ISSEHandlers,
  ISpanExplainRequest,
  ISpanExplainResponse,
} from '../types/ai-analysis';

dayjs.extend(_duration);

interface IApiError extends Error {
  httpStatus?: number;
  httpStatusText?: string;
  httpBody?: string;
  httpUrl?: string;
  httpQuery?: string;
}

type FetchOptions = {
  query?: string | Record<string, any> | null;
  method?: string;
  body?: string;
  credentials?: RequestCredentials;
  headers?: HeadersInit;
  signal?: AbortSignal;
};

// export for tests
export function getMessageFromError(errData: any, status: number): string {
  if (errData.code != null && errData.msg != null) {
    if (errData.code === status) {
      return errData.msg;
    }
    return `${errData.code} - ${errData.msg}`;
  }
  try {
    return JSON.stringify(errData);
  } catch {
    return String(errData);
  }
}

function unwrapApiEnvelope<T>(payload: IApiEnvelope<T> | T): T {
  if (payload && typeof payload === 'object' && 'data' in (payload as IApiEnvelope<T>)) {
    return (payload as IApiEnvelope<T>).data;
  }
  return payload as T;
}

function getJSON(url: string, options: FetchOptions = {}): Promise<any> {
  const { query = null, ...init } = options;
  (init as any).credentials = 'same-origin';
  let queryStr = '';

  if (query) {
    queryStr = `?${typeof query === 'string' ? query : queryString.stringify(query)}`;
  }

  return fetch(`${url}${queryStr}`, init as RequestInit).then((response: Response) => {
    if (response.status < 400) {
      return response.json();
    }
    return response.text().then((bodyText: string) => {
      let data: any;
      let bodyTextFmt: string | null;
      let errorMessage: string;
      try {
        data = JSON.parse(bodyText);
        bodyTextFmt = JSON.stringify(data, null, 2);
      } catch {
        data = null;
        bodyTextFmt = null;
      }
      if (data && Array.isArray(data.errors) && data.errors.length) {
        errorMessage = data.errors.map((err: any) => getMessageFromError(err, response.status)).join('; ');
      } else if (data?.error?.message) {
        errorMessage = data.error.message;
      } else {
        errorMessage = bodyText || `${response.status} - ${response.statusText}`;
      }
      if (typeof errorMessage === 'string') {
        errorMessage = errorMessage.trim();
      }
      const error: IApiError = new Error(`HTTP Error: ${errorMessage}`);
      error.httpStatus = response.status;
      error.httpStatusText = response.statusText;
      error.httpBody = bodyTextFmt || bodyText;
      error.httpUrl = url;
      error.httpQuery = typeof query === 'string' ? query : queryString.stringify(query || {});
      throw error;
    });
  });
}

async function streamSSE(
  url: string,
  body: string,
  handlers: ISSEHandlers,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body,
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text();
    try {
      const parsed = JSON.parse(errorText);
      if (parsed?.error?.message) {
        throw new Error(parsed.error.message);
      }
    } catch {
      // Ignore JSON parsing failure and use raw text.
    }
    throw new Error(errorText || `HTTP ${response.status} ${response.statusText}`);
  }
  if (!response.body) {
    throw new Error('Streaming response body is not available');
  }

  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let buffer = '';
  let currentEvent = 'message';
  let dataLines: string[] = [];

  const dispatchEvent = () => {
    if (!dataLines.length && currentEvent !== 'done') {
      currentEvent = 'message';
      return;
    }
    const data = dataLines.join('\n');
    if (currentEvent === 'error') {
      let message = data || 'Stream returned an error event';
      try {
        const parsed = JSON.parse(data);
        message = parsed?.error?.message || message;
      } catch {
        // Keep the raw SSE error payload.
      }
      handlers.onError?.(new Error(message));
    } else if (currentEvent === 'done') {
      handlers.onDone?.();
    } else {
      let chunk = data;
      try {
        const parsed = JSON.parse(data);
        if (typeof parsed?.chunk === 'string') {
          chunk = parsed.chunk;
        }
      } catch {
        // Keep the raw chunk if model/provider returns plain text.
      }
      handlers.onChunk?.(chunk);
    }
    currentEvent = 'message';
    dataLines = [];
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      if (buffer || dataLines.length) {
        const remaining = buffer.trim();
        if (remaining) {
          if (remaining.startsWith('data:')) {
            dataLines.push(remaining.slice(5).trim());
          } else {
            dataLines.push(remaining);
          }
        }
        dispatchEvent();
      }
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    lines.forEach(rawLine => {
      const line = rawLine.replace(/\r$/, '');
      if (!line) {
        dispatchEvent();
        return;
      }
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
        return;
      }
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    });
  }
}

export const DEFAULT_API_ROOT = prefixUrl('/api/');
export const ANALYTICS_ROOT = prefixUrl('/analytics/');
export const QUALITY_METRICS_ROOT = prefixUrl(getConfig().qualityMetrics?.apiEndpoint || '');
export const AI_ANALYSIS_ROOT = prefixUrl('/api/ai-analysis/');
export const DEFAULT_DEPENDENCY_LOOKBACK = dayjs.duration(1, 'weeks').asMilliseconds();

const JaegerAPI = {
  apiRoot: DEFAULT_API_ROOT,
  archiveTrace(id: string): Promise<any> {
    return getJSON(`${this.apiRoot}archive/${id}`, { method: 'POST' });
  },
  fetchDecoration(url: string): Promise<any> {
    return getJSON(url);
  },
  fetchDeepDependencyGraph(query: Record<string, any>): Promise<any> {
    return getJSON(`${ANALYTICS_ROOT}v1/dependencies`, { query });
  },
  fetchDependencies(endTs = new Date().getTime(), lookback = DEFAULT_DEPENDENCY_LOOKBACK): Promise<any> {
    return getJSON(`${this.apiRoot}dependencies`, { query: { endTs, lookback } });
  },
  fetchQualityMetrics(service: string, hours: number): Promise<any> {
    return getJSON(QUALITY_METRICS_ROOT, { query: { hours, service } });
  },
  fetchServiceOperations(serviceName: string): Promise<any> {
    return getJSON(`${this.apiRoot}services/${encodeURIComponent(serviceName)}/operations`);
  },
  transformOTLP(traces: any): Promise<any> {
    return getJSON(`${this.apiRoot}transform`, { method: 'POST', body: JSON.stringify(traces) });
  },
  fetchServiceServerOps(service: string): Promise<any> {
    return getJSON(`${this.apiRoot}operations`, {
      query: {
        service,
        spanKind: 'server',
      },
    });
  },
  fetchServices(): Promise<any> {
    return getJSON(`${this.apiRoot}services`);
  },
  fetchTrace(id: string): Promise<any> {
    return getJSON(`${this.apiRoot}traces/${id}`);
  },
  searchTraces(query: Record<string, any>): Promise<any> {
    return getJSON(`${this.apiRoot}traces`, { query });
  },
  fetchMetrics(metricType: string, serviceNameList: string[], query: Record<string, any>): Promise<any> {
    const servicesName = serviceNameList.map((serviceName: string) => `service=${serviceName}`).join(',');

    return getJSON(`${this.apiRoot}metrics/${metricType}`, {
      query: `${servicesName}&${queryString.stringify(query)}`,
    }).then((d: any) => ({ ...d, quantile: query.quantile }));
  },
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
    handlers: ISSEHandlers,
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

export default JaegerAPI;
