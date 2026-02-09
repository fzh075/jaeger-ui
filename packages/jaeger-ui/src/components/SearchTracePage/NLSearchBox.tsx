// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { useCallback, useEffect, useState } from 'react';
import { Button, Form, Input } from 'antd';

import AIAnalysisAPI from '../../api/ai-analysis';
import { IAICapabilities } from '../../types/ai-analysis';
import { ISearchFormPatch, mapParsedQueryToSearchFormPatch } from '../../utils/ai-analysis';

type TProps = {
  submitting?: boolean;
  onApplyPatch: (patch: ISearchFormPatch) => void;
};

const FormItem = Form.Item;

export default function NLSearchBox(props: TProps) {
  const { submitting = false, onApplyPatch } = props;
  const [nlQuery, setNlQuery] = useState('');
  const [nlParsing, setNlParsing] = useState(false);
  const [nlError, setNlError] = useState<string | null>(null);
  const [nlHint, setNlHint] = useState<{ confidence: number; explanation?: string } | null>(null);
  const [aiCapabilities, setAiCapabilities] = useState<IAICapabilities | null>(null);
  const [capabilitiesError, setCapabilitiesError] = useState<string | null>(null);
  const [capabilitiesLoaded, setCapabilitiesLoaded] = useState(false);

  useEffect(() => {
    let isCancelled = false;
    AIAnalysisAPI.fetchAICapabilities()
      .then(capabilities => {
        if (!isCancelled) {
          setAiCapabilities(capabilities);
          setCapabilitiesError(null);
          setCapabilitiesLoaded(true);
        }
      })
      .catch(error => {
        if (!isCancelled) {
          setAiCapabilities(null);
          setCapabilitiesError((error as Error).message || 'AI assistant is unavailable');
          setCapabilitiesLoaded(true);
        }
      });
    return () => {
      isCancelled = true;
    };
  }, []);

  const handleNLParse = useCallback(async () => {
    const trimmedQuery = nlQuery.trim();
    if (!trimmedQuery) return;

    setNlParsing(true);
    setNlError(null);
    setNlHint(null);
    try {
      const response = await AIAnalysisAPI.parseNLSearch({ query: trimmedQuery });
      onApplyPatch(mapParsedQueryToSearchFormPatch(response.parsed_query || {}));
      setNlHint({
        confidence: response.confidence || 0,
        explanation: response.explanation,
      });
    } catch (error) {
      setNlError((error as Error).message || 'Failed to parse natural language query');
    } finally {
      setNlParsing(false);
    }
  }, [nlQuery, onApplyPatch]);

  const aiNLSearchEnabled = Boolean(aiCapabilities?.features?.nl_search);
  const shouldShowCapabilityError = capabilitiesLoaded && !aiNLSearchEnabled && capabilitiesError;
  const shouldShowDisabledHint = capabilitiesLoaded && !aiNLSearchEnabled && !capabilitiesError;

  return (
    <FormItem
      label="Natural Language"
      validateStatus={nlError ? 'error' : undefined}
      help={
        nlError || (shouldShowCapabilityError ? `AI assistant unavailable: ${capabilitiesError}` : undefined)
      }
    >
      <div className="SearchForm--nlRow">
        <Input
          value={nlQuery}
          disabled={submitting || nlParsing || !aiNLSearchEnabled}
          placeholder="e.g. show me 500 errors from payment-service > 2s"
          onChange={e => setNlQuery(e.target.value)}
          onPressEnter={e => {
            e.preventDefault();
            handleNLParse();
          }}
        />
        <Button
          htmlType="button"
          className="SearchForm--nlParseBtn"
          loading={nlParsing}
          disabled={submitting || nlParsing || !aiNLSearchEnabled || !nlQuery.trim()}
          onClick={handleNLParse}
        >
          Parse
        </Button>
      </div>
      {shouldShowDisabledHint && (
        <div className="SearchForm--nlHint">AI natural language parsing is disabled on this instance.</div>
      )}
      {nlHint && (
        <div className="SearchForm--nlHint">
          Parsed with {(nlHint.confidence * 100).toFixed(0)}% confidence
          {nlHint.explanation ? `: ${nlHint.explanation}` : '.'}
        </div>
      )}
    </FormItem>
  );
}
