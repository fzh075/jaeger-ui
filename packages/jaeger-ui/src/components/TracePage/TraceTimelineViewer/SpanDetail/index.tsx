// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Divider } from 'antd';

import { IoLinkOutline } from 'react-icons/io5';
import AccordionAttributes from './AccordionAttributes';
import AccordionEvents from './AccordionEvents';
import AccordionLinks from './AccordionLinks';
import AccordionText from './AccordionText';
import DetailState from './DetailState';
import { formatDuration } from '../utils';
import CopyIcon from '../../../common/CopyIcon';
import LabeledList from '../../../common/LabeledList';
import JaegerAPI from '../../../../api/jaeger';

import { TNil } from '../../../../types';
import { Hyperlink } from '../../../../types/hyperlink';
import { IOtelSpan, IAttribute, IEvent } from '../../../../types/otel';
import { ISpanExplainResponse } from '../../../../types/ai-analysis';
import { parseStreamedExplainResponse, spanToAISpanData } from '../../../../utils/ai-analysis';

import './index.css';

type SpanDetailProps = {
  detailState: DetailState;
  linksGetter: ((links: ReadonlyArray<IAttribute>, index: number) => Hyperlink[]) | TNil;
  eventItemToggle: (spanID: string, event: IEvent) => void;
  eventsToggle: (spanID: string) => void;
  resourceToggle: (spanID: string) => void;
  span: IOtelSpan;
  attributesToggle: (spanID: string) => void;
  traceStartTime: number;
  warningsToggle: (spanID: string) => void;
  linksToggle: (spanID: string) => void;
  focusSpan: (uiFind: string) => void;
  currentViewRangeTime: [number, number];
  traceDuration: number;
  useOtelTerms: boolean;
  aiExplainEnabled?: boolean;
  aiStreamingEnabled?: boolean;
};

export default function SpanDetail(props: SpanDetailProps) {
  const {
    detailState,
    linksGetter,
    eventItemToggle,
    eventsToggle,
    resourceToggle,
    span,
    attributesToggle,
    traceStartTime,
    warningsToggle,
    linksToggle,
    focusSpan,
    currentViewRangeTime,
    traceDuration,
    useOtelTerms,
    aiExplainEnabled,
    aiStreamingEnabled,
  } = props;
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [explainResult, setExplainResult] = useState<ISpanExplainResponse | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const { isAttributesOpen, isResourceOpen, events: eventsState, isWarningsOpen, isLinksOpen } = detailState;
  const warnings = span.warnings;

  // Get links for display in AccordionLinks
  const links = span.links || [];

  // Display labels based on terminology flag
  const attributesLabel = useOtelTerms ? 'Attributes' : 'Tags';
  const resourceLabel = useOtelTerms ? 'Resource' : 'Process';
  const eventsLabel = useOtelTerms ? 'Events' : 'Logs';

  const overviewItems = [
    {
      key: 'svc',
      label: 'Service:',
      value: span.resource.serviceName,
    },
    {
      key: 'duration',
      label: 'Duration:',
      value: formatDuration(span.duration),
    },
    {
      key: 'start',
      label: 'Start Time:',
      value: formatDuration(span.relativeStartTime),
    },
  ];
  const deepLinkCopyText = `${window.location.origin}${window.location.pathname}?uiFind=${span.spanID}`;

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

          await JaegerAPI.explainSpanStream(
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
          if (parsed.error) throw new Error(parsed.error);
          setExplainResult(parsed);
        } catch (streamError) {
          if ((streamError as Error).name === 'AbortError') {
            throw streamError;
          }
          const fallback = await JaegerAPI.explainSpan(request);
          if (fallback.error) throw new Error(fallback.error);
          setExplainResult(fallback);
        }
      } else {
        const response = await JaegerAPI.explainSpan(request);
        if (response.error) throw new Error(response.error);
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

  return (
    <div>
      <div className="ub-flex ub-items-center">
        <h2 className="ub-flex-auto ub-m0">{span.name}</h2>
        <LabeledList
          className="ub-tx-right-align"
          dividerClassName="SpanDetail--divider"
          items={overviewItems}
        />
      </div>
      <Divider className="SpanDetail--divider ub-my1" />
      <div>
        <div>
          <AccordionAttributes
            data={span.attributes}
            label={attributesLabel}
            linksGetter={linksGetter}
            isOpen={isAttributesOpen}
            onToggle={() => attributesToggle(span.spanID)}
          />
          {span.resource.attributes && span.resource.attributes.length > 0 && (
            <AccordionAttributes
              className="ub-mb1"
              data={span.resource.attributes}
              label={resourceLabel}
              linksGetter={linksGetter}
              isOpen={isResourceOpen}
              onToggle={() => resourceToggle(span.spanID)}
            />
          )}
        </div>
        {span.events && span.events.length > 0 && (
          <AccordionEvents
            linksGetter={linksGetter}
            events={span.events}
            isOpen={eventsState.isOpen}
            openedItems={eventsState.openedItems}
            onToggle={() => eventsToggle(span.spanID)}
            onItemToggle={eventItem => eventItemToggle(span.spanID, eventItem)}
            timestamp={traceStartTime}
            currentViewRangeTime={currentViewRangeTime}
            traceDuration={traceDuration}
            spanID={span.spanID}
            useOtelTerms={useOtelTerms}
          />
        )}
        {warnings && warnings.length > 0 && (
          <AccordionText
            className="AccordianWarnings"
            headerClassName="AccordianWarnings--header"
            label={<span className="AccordianWarnings--label">Warnings</span>}
            data={warnings}
            isOpen={isWarningsOpen}
            onToggle={() => warningsToggle(span.spanID)}
          />
        )}
        {links && links.length > 0 && (
          <AccordionLinks
            data={links}
            isOpen={isLinksOpen}
            onToggle={() => linksToggle(span.spanID)}
            focusSpan={focusSpan}
            useOtelTerms={useOtelTerms}
          />
        )}
        {aiExplainEnabled && (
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
        )}
        <small className="SpanDetail--debugInfo">
          <span className="SpanDetail--debugLabel" data-label="SpanID:" /> {span.spanID}
          <CopyIcon
            copyText={deepLinkCopyText}
            icon={<IoLinkOutline />}
            placement="topRight"
            tooltipTitle="Copy deep link to this span"
            buttonText="Copy"
          />
        </small>
      </div>
    </div>
  );
}
