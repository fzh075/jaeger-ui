// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { useCallback, useEffect, useState } from 'react';
import { Button, Form, Input } from 'antd';

import AIAnalysisAPI from '../../api/ai-analysis';
import { IAICapabilities, INLSearchCandidates } from '../../types/ai-analysis';
import { ISearchFormPatch, mapParsedQueryToSearchFormPatch } from '../../utils/ai-analysis';

type TProps = {
  submitting?: boolean;
  onApplyPatch: (patch: ISearchFormPatch) => void;
  candidates: INLSearchCandidates;
};

const FormItem = Form.Item;
const LOW_CONFIDENCE_THRESHOLD = 0.7;

export default function NLSearchBox(props: TProps) {
  const { submitting = false, onApplyPatch, candidates } = props;
  const [nlQuery, setNlQuery] = useState('');
  const [nlParsing, setNlParsing] = useState(false);
  const [nlError, setNlError] = useState<string | null>(null);
  const [nlHint, setNlHint] = useState<{
    confidence: number;
    explanation?: string;
    lowConfidence: boolean;
    customTimeRange: boolean;
  } | null>(null);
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
      const response = await AIAnalysisAPI.parseNLSearch({ query: trimmedQuery, candidates });
      const confidence = response.confidence || 0;
      onApplyPatch(mapParsedQueryToSearchFormPatch(response.parsed_query || {}));
      setNlHint({
        confidence,
        explanation: response.explanation,
        lowConfidence: confidence < LOW_CONFIDENCE_THRESHOLD,
        customTimeRange: response.parsed_query?.lookback === 'custom',
      });
    } catch (error) {
      setNlError((error as Error).message || 'Failed to parse natural language query');
    } finally {
      setNlParsing(false);
    }
  }, [nlQuery, onApplyPatch, candidates]);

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
        <div className={`SearchForm--nlHint${nlHint.lowConfidence ? ' SearchForm--nlHintWarning' : ''}`}>
          {nlHint.lowConfidence ? 'Low confidence parse: ' : 'Parsed with '}
          {(nlHint.confidence * 100).toFixed(0)}% confidence
          {nlHint.lowConfidence ? '. Please verify service, operation, tags, lookback, and time filters' : ''}
          {nlHint.lowConfidence && nlHint.customTimeRange
            ? '; custom start/end time may require manual correction'
            : ''}
          {nlHint.explanation ? `: ${nlHint.explanation}` : '.'}
        </div>
      )}
    </FormItem>
  );
}
