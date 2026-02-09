// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

jest.mock('isomorphic-fetch', () =>
  jest.fn(() =>
    Promise.resolve({
      status: 200,
      json: () => Promise.resolve({ data: null }),
    })
  )
);

import fetchMock from 'isomorphic-fetch';

import AIAnalysisAPI, { AI_ANALYSIS_ROOT } from './ai-analysis';

const defaultOptions = {
  credentials: 'same-origin',
};

describe('AIAnalysisAPI', () => {
  it('fetchAICapabilities() should GET capabilities endpoint', () => {
    AIAnalysisAPI.fetchAICapabilities();
    expect(fetchMock).toHaveBeenLastCalledWith(`${AI_ANALYSIS_ROOT}capabilities`, defaultOptions);
  });

  it('fetchAICapabilities() should unwrap API envelope', async () => {
    const capabilities = {
      features: {
        nl_search: true,
        span_explanation: true,
        smart_filter: true,
      },
      streaming: true,
      provider: 'mock',
      model: 'mock-model',
      request_timeout_ms: 30000,
      max_input_bytes: 262144,
    };
    fetchMock.mockReturnValue(
      Promise.resolve({
        status: 200,
        json: () => Promise.resolve({ data: capabilities }),
      })
    );

    await expect(AIAnalysisAPI.fetchAICapabilities()).resolves.toEqual(capabilities);
  });

  it('parseNLSearch() should POST NL query', () => {
    const payload = { query: 'show errors in payment-service > 2s' };
    AIAnalysisAPI.parseNLSearch(payload);
    expect(fetchMock).toHaveBeenLastCalledWith(`${AI_ANALYSIS_ROOT}nl-search/parse`, {
      ...defaultOptions,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  });

  it('explainSpan() should POST span payload', () => {
    const payload = {
      span_data: {
        trace_id: 'trace-id',
        span_id: 'span-id',
        service_name: 'checkout',
        operation_name: 'POST /checkout',
        duration: '230ms',
        status: 'ERROR',
      },
    };
    AIAnalysisAPI.explainSpan(payload);
    expect(fetchMock).toHaveBeenLastCalledWith(`${AI_ANALYSIS_ROOT}spans/explain`, {
      ...defaultOptions,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  });

  it('classifySpans() should POST spans for classification', () => {
    const payload = {
      spans: [
        {
          trace_id: 'trace-id',
          span_id: 'span-id',
          service_name: 'checkout',
          operation_name: 'POST /checkout',
          duration: '230ms',
          status: 'OK',
        },
      ],
    };
    AIAnalysisAPI.classifySpans(payload);
    expect(fetchMock).toHaveBeenLastCalledWith(`${AI_ANALYSIS_ROOT}spans/classify`, {
      ...defaultOptions,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  });
});
