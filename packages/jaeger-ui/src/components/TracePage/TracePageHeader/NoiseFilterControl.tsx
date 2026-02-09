// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { Button, Switch } from 'antd';

type TProps = {
  enabled?: boolean;
  loading?: boolean;
  hiddenCount?: number;
  error?: string | null;
  onToggle?: (enabled: boolean) => void;
  onClear?: () => void;
};

export default function NoiseFilterControl(props: TProps) {
  const { enabled, loading, hiddenCount, error, onToggle, onClear } = props;

  return (
    <div className="TracePageHeader--noiseFilter">
      <span className="TracePageHeader--noiseFilterLabel">Hide AI Noise</span>
      <Switch
        size="small"
        checked={Boolean(enabled)}
        disabled={loading}
        onChange={checked => onToggle?.(checked)}
      />
      {loading && <span className="TracePageHeader--noiseFilterState">Classifying spans...</span>}
      {!loading && enabled && (hiddenCount || 0) > 0 && (
        <>
          <span className="TracePageHeader--noiseFilterState">{`Hidden ${hiddenCount || 0} spans`}</span>
          <Button
            className="TracePageHeader--noiseFilterClear"
            htmlType="button"
            type="link"
            onClick={onClear}
          >
            Show all
          </Button>
        </>
      )}
      {!loading && error && <span className="TracePageHeader--noiseFilterError">{error}</span>}
    </div>
  );
}
