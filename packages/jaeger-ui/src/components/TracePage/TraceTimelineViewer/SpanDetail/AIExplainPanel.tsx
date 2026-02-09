// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from 'antd';

import AIAnalysisAPI from '../../../../api/ai-analysis';
import { ISpanExplainResponse } from '../../../../types/ai-analysis';
import { IOtelSpan } from '../../../../types/otel';
import { parseStreamedExplainResponse, spanToAISpanData } from '../../../../utils/ai-analysis';

type TProps = {
  span: IOtelSpan;
  aiExplainEnabled?: boolean;
  aiStreamingEnabled?: boolean;
};

export default function AIExplainPanel(props: TProps) {
  const { span, aiExplainEnabled, aiStreamingEnabled } = props;
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [explainResult, setExplainResult] = useState<ISpanExplainResponse | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    },
    []
  );

  useEffect(() => {
    setExplainLoading(false);
    setExplainError(null);
    setExplainResult(null);
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, [span.spanID]);

  const handleExplain = useCallback(async () => {
    if (!aiExplainEnabled || explainLoading) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setExplainLoading(true);
    setExplainError(null);
    setExplainResult(null);

    const request = {
      span_data: spanToAISpanData(span),
    };

    try {
      if (aiStreamingEnabled) {
        try {
          let streamedText = '';
          let streamError: Error | null = null;

          await AIAnalysisAPI.explainSpanStream(
            request,
            {
              onChunk: chunk => {
                streamedText = `${streamedText}${chunk}`;
                setExplainResult({ explanation: streamedText });
              },
              onError: error => {
                streamError = error;
                controller.abort();
              },
            },
            controller.signal
          ).catch(error => {
            if (!streamError) throw error;
          });

          if (streamError) {
            throw streamError;
          }

          const parsed = parseStreamedExplainResponse(streamedText);
          setExplainResult(parsed);
        } catch (streamError) {
          if ((streamError as Error).name === 'AbortError') {
            throw streamError;
          }
          const fallback = await AIAnalysisAPI.explainSpan(request);
          setExplainResult(fallback);
        }
      } else {
        const response = await AIAnalysisAPI.explainSpan(request);
        setExplainResult(response);
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        setExplainError((error as Error).message || 'Failed to explain span');
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setExplainLoading(false);
    }
  }, [aiExplainEnabled, aiStreamingEnabled, explainLoading, span]);

  if (!aiExplainEnabled) {
    return null;
  }

  return (
    <div className="SpanDetail--aiExplain">
      <Button
        className="SpanDetail--aiExplainButton"
        htmlType="button"
        size="small"
        loading={explainLoading}
        disabled={explainLoading}
        onClick={handleExplain}
      >
        Explain Span
      </Button>
      {explainError && <div className="SpanDetail--aiExplainError">{explainError}</div>}
      {explainResult && (
        <div className="SpanDetail--aiExplainCard">
          {explainResult.summary && (
            <div className="SpanDetail--aiExplainSummary">
              <strong>Summary:</strong> {explainResult.summary}
            </div>
          )}
          {explainResult.explanation && (
            <div className="SpanDetail--aiExplainText">{explainResult.explanation}</div>
          )}
          {!!explainResult.possible_causes?.length && (
            <div className="SpanDetail--aiExplainSection">
              <strong>Possible Causes</strong>
              <ul>
                {explainResult.possible_causes.map(cause => (
                  <li key={cause}>{cause}</li>
                ))}
              </ul>
            </div>
          )}
          {!!explainResult.suggestions?.length && (
            <div className="SpanDetail--aiExplainSection">
              <strong>Suggestions</strong>
              <ul>
                {explainResult.suggestions.map(suggestion => (
                  <li key={suggestion}>{suggestion}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
