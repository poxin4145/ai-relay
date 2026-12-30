'use client';

import React, { useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import type { AdminData, ProviderBalanceInfo, ProviderKeyInfo } from '../types';
import type { KeyTestResult } from '../adminHandlers';
import ProviderTable from './ProviderTable';
import ProviderConfigEditor from './ProviderConfigEditor';

const CustomProviderModal = dynamic(() => import('./CustomProviderModal'), { ssr: false });

interface KeysTabProps {
  data: AdminData;
  lang: 'zh' | 'en';
  t: any;
  selectedProvider: string | null;
  setSelectedProvider: (provider: string | null) => void;
  providerKeys: ProviderKeyInfo[] | null;
  providerBalances?: Record<string, ProviderBalanceInfo>;
  balancesLoading?: boolean;
  onRefreshBalances?: (providerId?: string, forceRefresh?: boolean) => Promise<void>;
  onUpdateProviderSettings?: (
    providerId: string,
    patch: {
      enabled?: boolean;
      tier?: 1 | 2 | 3;
      weight?: number;
      priceMultiplier?: number;
      keyStrategy?: 'round-robin' | 'fill-first';
      modelMapping?: Record<string, string>;
    }
  ) => Promise<void>;
  onUpdateKeyMeta?: (
    providerId: string,
    hash: string,
    patch: {
      label?: string;
      enabled?: boolean;
      weight?: number;
      expiresAt?: string;
      clearExpiresAt?: boolean;
      status?: 'active' | 'exhausted' | 'invalid';
      restore?: boolean;
    }
  ) => Promise<void>;
  onReorderKeys?: (providerId: string, order: string[]) => Promise<boolean | void>;
  providerFallbacks: {
    current: string[];
    staticDefault: string | null;
    staticDefaults: string[];
    isOverride: boolean;
    availableModels: Record<string, { id: string; displayName: string }[]>;
  } | null;
  newKeyInput: string;
  setNewKeyInput: (val: string) => void;
  operationLoading: boolean;
  configMessage: { text: string; type: 'success' | 'error' } | null;
  setConfigMessage: (msg: { text: string; type: 'success' | 'error' } | null) => void;
  testingHash: string | null;
  testingInput: boolean;
  keyTestResults?: Record<string, KeyTestResult>;
  activeFallbacks: string[];
  setActiveFallbacks: (fallbacks: string[]) => void;
  selectedFallbackToAdd: string;
  setSelectedFallbackToAdd: (val: string) => void;
  onAddKey: () => Promise<boolean | void>;
  onDeleteKey: (providerId: string, hash: string, skipConfirm?: boolean) => Promise<void>;
  onTestKey: (providerId: string, hash: string, modelId?: string) => Promise<void>;
  onTestInputKey: (modelId?: string) => Promise<{ valid: boolean; error?: string } | void>;
  onTestAndAddKey: (modelId?: string) => Promise<{ ok: boolean; testFailed?: boolean; error?: string } | void>;
  onSaveFallbacks: (newChain: string[]) => Promise<void>;
  onResetFallbacks: () => Promise<void>;
  customProviderModalOpen: boolean;
  setCustomProviderModalOpen: (val: boolean) => void;
  editingCustomProvider: any;
  setEditingCustomProvider: (val: any) => void;
  initialTemplateId?: string | null;
  setInitialTemplateId?: (val: string | null) => void;
  onSaveCustomProvider: (provider: any) => Promise<void>;
  onTestCustomProvider: (provider: any, apiKeyValue: string, modelId?: string) => Promise<any>;
  onFetchProviderModels: (provider: any, apiKeyValue: string) => Promise<{ models: any[]; baseUrl?: string; userAgent?: string | null }>;
  onImportProviderLink?: (link: string) => Promise<boolean>;
  onDeleteCustomProvider: (name: string, skipConfirm?: boolean) => Promise<void>;
  apiKey: string;
}

export default function KeysTab(props: KeysTabProps) {
  const {
    data,
    lang,
    t,
    selectedProvider,
    setSelectedProvider,
    providerKeys,
    providerFallbacks,
    newKeyInput,
    setNewKeyInput,
    operationLoading,
    configMessage,
    setConfigMessage,
    testingHash,
    testingInput,
    keyTestResults = {},
    activeFallbacks,
    setActiveFallbacks,
    selectedFallbackToAdd,
    setSelectedFallbackToAdd,
    onAddKey,
    onDeleteKey,
    onTestKey,
    onTestInputKey,
    onTestAndAddKey,
    onSaveFallbacks,
    onResetFallbacks,
    customProviderModalOpen,
    setCustomProviderModalOpen,
    editingCustomProvider,
    setEditingCustomProvider,
    initialTemplateId,
    setInitialTemplateId,
    onSaveCustomProvider,
    onTestCustomProvider,
    onFetchProviderModels,
    onImportProviderLink,
    onDeleteCustomProvider,
    providerBalances = {},
    balancesLoading = false,
    onRefreshBalances,
    onUpdateProviderSettings,
    onUpdateKeyMeta,
    onReorderKeys,
    apiKey,
  } = props;

  const isZh = lang === 'zh';
  const editorSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedProvider && editorSectionRef.current) {
      editorSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedProvider]);

  const openQuickAdd = (templateId?: string) => {
    setEditingCustomProvider(null);
    setInitialTemplateId?.(templateId || null);
    setCustomProviderModalOpen(true);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <style dangerouslySetInnerHTML={{ __html: `
        .provider-row {
          transition: background-color 0.15s ease;
          cursor: pointer;
        }
        .provider-row:hover {
          background-color: rgba(255, 255, 255, 0.035) !important;
        }
        .provider-row.selected {
          background-color: rgba(59, 130, 246, 0.1) !important;
          box-shadow: inset 3px 0 0 #3b82f6;
        }
        .quick-start-card {
          transition: transform 0.15s ease, border-color 0.15s ease, background-color 0.15s ease;
        }
        .quick-start-card:hover {
          transform: translateY(-1px);
          border-color: rgba(96, 165, 250, 0.55) !important;
          background-color: rgba(37, 99, 235, 0.14) !important;
        }
        .config-card {
          animation: slideDown 0.25s cubic-bezier(0.16, 1, 0.3, 1);
        }
        @keyframes slideDown {
          from {
            opacity: 0;
            transform: translateY(-8px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .styled-table th {
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          font-weight: 500;
          color: #9ca3af;
        }
        .styled-table td {
          border-bottom: 1px solid rgba(255, 255, 255, 0.04);
        }
        .custom-select {
          appearance: none;
          background-image: url("data:image/svg+xml;utf8,<svg fill='none' height='24' stroke='%239ca3af' stroke-linecap='round' stroke-linejoin='round' stroke-width='2' viewBox='0 0 24 24' width='24' xmlns='http://www.w3.org/2000/svg'><polyline points='6 9 12 15 18 9'/></svg>");
          background-repeat: no-repeat;
          background-position: right 0.5rem center;
          background-size: 1rem;
          padding-right: 2rem !important;
        }
      `}} />

      {configMessage && !selectedProvider && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '10px',
            fontSize: '0.88rem',
            border: configMessage.type === 'success' ? '1px solid rgba(16, 185, 129, 0.25)' : '1px solid rgba(239, 68, 68, 0.28)',
            backgroundColor: configMessage.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
            color: configMessage.type === 'success' ? '#34d399' : '#fca5a5',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '0.75rem',
            animation: 'slideDown 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <span style={{
            minWidth: 0,
            maxHeight: '8rem',
            overflowY: 'auto',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
            whiteSpace: 'pre-wrap',
            lineHeight: 1.45,
          }}>{configMessage.text}</span>
          <button
            type="button"
            onClick={() => setConfigMessage(null)}
            aria-label={isZh ? '关闭提示' : 'Dismiss'}
            style={{
              background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '1.2rem', padding: '0 0.4rem',
              lineHeight: 1,
              flexShrink: 0,
            }}
          >
            ×
          </button>
        </div>
      )}

      {/* Selected Provider Key Editor (placed directly above or below? Scroll smoothly into view right below the table or right here) */}
      <div ref={editorSectionRef}>
        <ProviderConfigEditor
          key={selectedProvider || "none"}
          data={data}
          lang={lang}
          t={t}
          selectedProvider={selectedProvider}
          setSelectedProvider={setSelectedProvider}
          providerKeys={providerKeys}
          providerFallbacks={providerFallbacks}
          newKeyInput={newKeyInput}
          setNewKeyInput={setNewKeyInput}
          operationLoading={operationLoading}
          configMessage={configMessage}
          setConfigMessage={setConfigMessage}
          testingHash={testingHash}
          testingInput={testingInput}
          keyTestResults={keyTestResults}
          activeFallbacks={activeFallbacks}
          setActiveFallbacks={setActiveFallbacks}
          selectedFallbackToAdd={selectedFallbackToAdd}
          setSelectedFallbackToAdd={setSelectedFallbackToAdd}
          onAddKey={onAddKey}
          onDeleteKey={onDeleteKey}
          onTestKey={onTestKey}
          onTestInputKey={onTestInputKey}
          onTestAndAddKey={onTestAndAddKey}
          onSaveFallbacks={onSaveFallbacks}
          onResetFallbacks={onResetFallbacks}
          setEditingCustomProvider={setEditingCustomProvider}
          setCustomProviderModalOpen={setCustomProviderModalOpen}
          onDeleteCustomProvider={onDeleteCustomProvider}
          onUpdateProviderSettings={onUpdateProviderSettings}
          onUpdateKeyMeta={onUpdateKeyMeta}
          onReorderKeys={onReorderKeys}
          providerBalance={selectedProvider ? providerBalances[selectedProvider] : undefined}
          onRefreshBalance={onRefreshBalances && selectedProvider ? () => onRefreshBalances(selectedProvider, true) : undefined}
          apiKey={apiKey}
        />
      </div>

      <ProviderTable
        data={data}
        selectedProvider={selectedProvider}
        setSelectedProvider={setSelectedProvider}
        setEditingCustomProvider={setEditingCustomProvider}
        setCustomProviderModalOpen={setCustomProviderModalOpen}
        onOpenQuickAdd={openQuickAdd}
        onImportProviderLink={onImportProviderLink}
        providerBalances={providerBalances}
        balancesLoading={balancesLoading}
        onRefreshBalances={onRefreshBalances}
        onUpdateProviderSettings={onUpdateProviderSettings}
        operationLoading={operationLoading}
        apiKey={apiKey}
        lang={lang}
        t={t}
      />

      {customProviderModalOpen && (
        <CustomProviderModal
          apiKey={apiKey}
          key={editingCustomProvider?.id || editingCustomProvider?.name || "new"}
          data={data}
          lang={lang}
          t={t}
          customProviderModalOpen={customProviderModalOpen}
          setCustomProviderModalOpen={setCustomProviderModalOpen}
          editingCustomProvider={editingCustomProvider}
          setEditingCustomProvider={setEditingCustomProvider}
          initialTemplateId={initialTemplateId}
          setInitialTemplateId={setInitialTemplateId}
          onSaveCustomProvider={onSaveCustomProvider}
          onTestCustomProvider={onTestCustomProvider}
          onFetchProviderModels={onFetchProviderModels}
          onImportProviderLink={onImportProviderLink}
          providerKeys={providerKeys}
        />
      )}
    </div>
  );
}
