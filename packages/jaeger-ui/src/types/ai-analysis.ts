// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

export type IAIAnalysisFeatures = {
  nl_search: boolean;
  span_explanation: boolean;
  smart_filter: boolean;
};

export type IAICapabilities = {
  features: IAIAnalysisFeatures;
  streaming: boolean;
  provider: string;
  model: string;
  request_timeout_ms: number;
  max_input_bytes: number;
};

export type IApiMeta = {
  provider?: string;
  model?: string;
  latency_ms?: number;
};

export type IApiEnvelope<T> = {
  data: T;
  meta?: IApiMeta;
};

export type INLSearchRequest = {
  query: string;
  language?: string;
  candidates?: INLSearchCandidates;
};

export type INLSearchCandidates = {
  services?: string[];
  operations?: string[];
  lookbacks?: string[];
  tag_keys?: string[];
};

export type IParsedQuery = {
  service_name?: string;
  span_name?: string;
  duration_min?: string;
  duration_max?: string;
  lookback?: string;
  start_time_min?: string;
  start_time_max?: string;
  attributes?: Record<string, string>;
  limit?: number;
};

export type INLSearchResponse = {
  parsed_query: IParsedQuery;
  confidence: number;
  explanation?: string;
};

export type ISpanEventData = {
  name: string;
  timestamp: string;
  attributes?: Record<string, string>;
};

export type ISpanData = {
  trace_id: string;
  span_id: string;
  service_name: string;
  operation_name: string;
  duration: string;
  status: string;
  status_message?: string;
  attributes?: Record<string, string>;
  events?: ISpanEventData[];
  parent_span_id?: string;
  children?: number;
};

export type ISpanExplainRequest = {
  span_data: ISpanData;
  context?: string;
  language?: string;
};

export type ISpanExplainResponse = {
  explanation: string;
  summary?: string;
  possible_causes?: string[];
  suggestions?: string[];
};

export type IClassifyRequest = {
  spans: ISpanData[];
};

export type ISpanClassification = {
  category: string;
  is_noise: boolean;
  importance: number;
  reason?: string;
};

export type IClassifyResponse = {
  classifications: Record<string, ISpanClassification>;
};
