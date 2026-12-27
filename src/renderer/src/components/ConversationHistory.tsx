import React, { useMemo, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import {
  Alert,
  Badge,
  Button,
  Card,
  IconButton,
  Tooltip,
  Typography,
} from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileDown,
  History,
  MessageSquare,
  Mic,
  PhoneIncoming,
  Trash2,
  X,
} from 'lucide-react';
import { groupTranscriptTurns } from '@shared/transcriptTurns';
import type { PdfExportResult, SavedConversation } from '@shared/types';
import { useI18n } from '../i18n/useI18n';

const MAX_HISTORY_CAPACITY = 10;

const styles = stylex.create({
  wrapper: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space3,
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.space3,
    marginBottom: spacing.space3,
  },
  titleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
    flexWrap: 'wrap',
  },
  alertIcon: {
    height: '29px',
    marginTop: 0,
  },
  alertWrap: {
    position: 'relative',
  },
  alertCloseBtn: {
    position: 'absolute',
    top: spacing.space3,
    insetInlineEnd: spacing.space3,
    zIndex: 1,
  },
  emptyState: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.space2,
    paddingTop: spacing.space10,
    paddingBottom: spacing.space10,
    paddingLeft: spacing.space4,
    paddingRight: spacing.space4,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
    textAlign: 'center',
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space3,
  },
  itemCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space2,
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  itemTop: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.space3,
  },
  itemMeta: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space15,
    flex: 1,
    minWidth: '220px',
  },
  itemBadges: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.space15,
  },
  itemActions: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space15,
    flexShrink: 0,
  },
  previewBox: {
    paddingTop: spacing.space15,
    paddingBottom: spacing.space15,
    paddingLeft: spacing.space2,
    paddingRight: spacing.space2,
    borderRadius: shape.radiusSm,
    backgroundColor: colors.backgroundOverlay,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  previewText: {
    overflow: 'hidden',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
  },
  turnsFeed: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space2,
    maxHeight: '360px',
    overflowY: 'auto',
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundOverlay,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  turnRow: {
    display: 'flex',
    width: '100%',
  },
  turnRowSelf: {
    justifyContent: 'flex-end',
  },
  turnRowRemote: {
    justifyContent: 'flex-start',
  },
  bubble: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space15,
    paddingTop: spacing.space2,
    paddingBottom: spacing.space2,
    paddingLeft: spacing.space3,
    paddingRight: spacing.space3,
    borderRadius: shape.radiusMd,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    maxWidth: '86%',
    minWidth: '220px',
  },
  selfBubble: {
    backgroundColor: colors.fillBrandWeak,
    borderColor: colors.strokeBrandWeak,
    borderRightWidth: '3px',
    borderRightColor: colors.strokeBrandStrong,
  },
  remoteBubble: {
    backgroundColor: colors.fillInformationWeak,
    borderColor: colors.strokeInformationWeak,
    borderLeftWidth: '3px',
    borderLeftColor: colors.strokeInformationStrong,
  },
  bubbleMeta: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space3,
  },
  originalRow: {
    paddingTop: spacing.space15,
    borderTopWidth: borders.hairline,
    borderTopStyle: 'solid',
    borderTopColor: colors.strokeWeak,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
});

function formatDurationSec(durationSec: number): string {
  const safe = Math.max(0, Math.floor(durationSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getBasename(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

interface ConversationHistoryItemProps {
  conversation: SavedConversation;
  expanded: boolean;
  exporting: boolean;
  onToggleExpand: () => void;
  onExportPdf: () => void;
  onDelete: () => void;
}

const ConversationHistoryItem: React.FC<ConversationHistoryItemProps> = ({
  conversation,
  expanded,
  exporting,
  onToggleExpand,
  onExportPdf,
  onDelete,
}) => {
  const { t, langLabel, locale } = useI18n();

  const turns = useMemo(
    () => groupTranscriptTurns(conversation.entries),
    [conversation.entries]
  );

  const formattedDate = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(conversation.startedAt));
    } catch {
      return new Date(conversation.startedAt).toLocaleString();
    }
  }, [conversation.startedAt, locale]);

  const sourceLabel = conversation.incomingEnabled
    ? conversation.incomingSourceLabel || t('incoming.targetAppAll')
    : t('pdf.outboundOnly');

  const firstTurn = turns[0];
  const previewText = firstTurn
    ? firstTurn.translated?.text ?? firstTurn.original?.text ?? ''
    : '';

  return (
    <div {...stylex.props(styles.itemCard)}>
      <div {...stylex.props(styles.itemTop)}>
        <div {...stylex.props(styles.itemMeta)}>
          <Typography variant="h6" color="strong">
            {formattedDate}
          </Typography>

          <div {...stylex.props(styles.itemBadges)}>
            <Badge tone="brand">
              <Badge.Label>
                {langLabel(conversation.sourceLanguage)}{' '}
                {conversation.incomingEnabled ? '⇄' : '→'}{' '}
                {langLabel(conversation.targetLanguage)}
              </Badge.Label>
            </Badge>

            <Badge tone={conversation.incomingEnabled ? 'information' : 'neutral'}>
              <Badge.Icon>
                {conversation.incomingEnabled ? (
                  <PhoneIncoming size={12} />
                ) : (
                  <Mic size={12} />
                )}
              </Badge.Icon>
              <Badge.Label>{sourceLabel}</Badge.Label>
            </Badge>

            <Badge tone="neutral">
              <Badge.Icon>
                <Clock size={12} />
              </Badge.Icon>
              <Badge.Label>{formatDurationSec(conversation.durationSec)}</Badge.Label>
            </Badge>

            <Badge tone="neutral">
              <Badge.Icon>
                <MessageSquare size={12} />
              </Badge.Icon>
              <Badge.Label>{t('history.turnsCount', { count: turns.length })}</Badge.Label>
            </Badge>
          </div>
        </div>

        <div {...stylex.props(styles.itemActions)}>
          <Button
            variant="secondary"
            size="small"
            disabled={exporting}
            onClick={onExportPdf}
          >
            <Button.Icon>
              <FileDown size={14} />
            </Button.Icon>
            <Button.Label>
              {exporting ? t('history.exportingPdf') : t('history.exportPdf')}
            </Button.Label>
          </Button>

          <Button variant="tertiary" size="small" onClick={onToggleExpand}>
            <Button.Icon>
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </Button.Icon>
            <Button.Label>
              {expanded ? t('history.hideTranscript') : t('history.showTranscript')}
            </Button.Label>
          </Button>

          <Tooltip>
            <Tooltip.Trigger asChild>
              <IconButton
                aria-label={t('history.deleteAria')}
                size="small"
                variant="tertiary"
                onClick={onDelete}
              >
                <Trash2 size={14} />
              </IconButton>
            </Tooltip.Trigger>
            <Tooltip.Content side="top">{t('history.deleteAria')}</Tooltip.Content>
          </Tooltip>
        </div>
      </div>

      {!expanded && previewText && (
        <div {...stylex.props(styles.previewBox)}>
          <Typography variant="bodySm" color="weak" stylex={styles.previewText}>
            {previewText}
          </Typography>
        </div>
      )}

      {expanded && (
        <div {...stylex.props(styles.turnsFeed)}>
          {turns.map((turn) => {
            const isSelf = turn.speaker === 'self';
            const time = new Date(turn.timestamp).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
            const origLang =
              turn.original?.language ??
              (isSelf ? conversation.sourceLanguage : conversation.targetLanguage);
            const transLang =
              turn.translated?.language ??
              (isSelf ? conversation.targetLanguage : conversation.sourceLanguage);

            const primaryText = turn.translated?.text ?? turn.original?.text ?? '';
            const showSecondaryOriginal = Boolean(turn.translated && turn.original);

            return (
              <div
                key={turn.id}
                {...stylex.props(
                  styles.turnRow,
                  isSelf ? styles.turnRowSelf : styles.turnRowRemote
                )}
              >
                <div
                  {...stylex.props(
                    styles.bubble,
                    isSelf ? styles.selfBubble : styles.remoteBubble
                  )}
                >
                  <div {...stylex.props(styles.bubbleMeta)}>
                    <Badge tone={isSelf ? 'brand' : 'information'}>
                      <Badge.Icon>
                        {isSelf ? <Mic size={12} /> : <PhoneIncoming size={12} />}
                      </Badge.Icon>
                      <Badge.Label>
                        {isSelf
                          ? turn.translated
                            ? t('transcript.sent', { lang: langLabel(transLang) })
                            : t('transcript.you', { lang: langLabel(origLang) })
                          : t('transcript.remote', {
                              lang: langLabel(turn.translated ? transLang : origLang),
                            })}
                      </Badge.Label>
                    </Badge>
                    <Typography variant="captionSm" color="weak">
                      {time}
                    </Typography>
                  </div>

                  <Typography variant="bodyMd" color="strong">
                    {primaryText}
                  </Typography>

                  {showSecondaryOriginal && turn.original && (
                    <div {...stylex.props(styles.originalRow)}>
                      <Typography variant="captionSm" color="weak">
                        {t('transcript.originalLabel', { lang: langLabel(origLang) })}
                      </Typography>
                      <Typography variant="bodySm" color="weak">
                        {turn.original.text}
                      </Typography>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface ConversationHistoryProps {
  conversations: SavedConversation[];
  onDelete: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onExportPdf: (id: string) => Promise<PdfExportResult>;
  onOpenPdf: (filePath: string) => Promise<void>;
}

export const ConversationHistory: React.FC<ConversationHistoryProps> = ({
  conversations,
  onDelete,
  onClearAll,
  onExportPdf,
  onOpenPdf,
}) => {
  const { t } = useI18n();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [lastExportPath, setLastExportPath] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const handleExport = async (id: string) => {
    setExportingId(id);
    setExportError(null);
    setLastExportPath(null);
    try {
      const result = await onExportPdf(id);
      if (result.saved && result.filePath) {
        setLastExportPath(result.filePath);
      } else if (result.error) {
        setExportError(result.error);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingId(null);
    }
  };

  return (
    <div {...stylex.props(styles.wrapper)}>
      {lastExportPath && (
        <div {...stylex.props(styles.alertWrap)}>
          <Alert tone="success" layout="horizontal">
            <Alert.Icon stylex={styles.alertIcon}>
              <CheckCircle2 size={18} />
            </Alert.Icon>
            <Alert.Content>
              <Alert.Heading>{t('history.exportedNotice')}</Alert.Heading>
              <Alert.Description>{getBasename(lastExportPath)}</Alert.Description>
              <Alert.Actions>
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => void onOpenPdf(lastExportPath)}
                >
                  <Button.Icon>
                    <ExternalLink size={13} />
                  </Button.Icon>
                  <Button.Label>{t('history.openPdf')}</Button.Label>
                </Button>
              </Alert.Actions>
            </Alert.Content>
          </Alert>
          <IconButton
            aria-label={t('preflight.dismissAria')}
            size="small"
            variant="tertiary"
            stylex={styles.alertCloseBtn}
            onClick={() => setLastExportPath(null)}
          >
            <X size={14} />
          </IconButton>
        </div>
      )}

      {exportError && (
        <div {...stylex.props(styles.alertWrap)}>
          <Alert tone="error" layout="horizontal">
            <Alert.Icon stylex={styles.alertIcon}>
              <AlertCircle size={18} />
            </Alert.Icon>
            <Alert.Content>
              <Alert.Heading>{t('alert.error.title')}</Alert.Heading>
              <Alert.Description>{exportError}</Alert.Description>
            </Alert.Content>
          </Alert>
          <IconButton
            aria-label={t('preflight.dismissAria')}
            size="small"
            variant="tertiary"
            stylex={styles.alertCloseBtn}
            onClick={() => setExportError(null)}
          >
            <X size={14} />
          </IconButton>
        </div>
      )}

      <Card>
        <Card.Content>
          <div {...stylex.props(styles.header)}>
            <div {...stylex.props(styles.titleRow)}>
              <History size={18} />
              <Card.Heading>{t('history.title')}</Card.Heading>
              <Badge tone="neutral">
                <Badge.Label>
                  {t('history.capacityBadge', {
                    count: conversations.length,
                    max: MAX_HISTORY_CAPACITY,
                  })}
                </Badge.Label>
              </Badge>
            </div>

            <Button
              variant="tertiary"
              size="small"
              disabled={conversations.length === 0}
              onClick={() => {
                setExpandedId(null);
                void onClearAll();
              }}
            >
              <Button.Icon>
                <Trash2 size={14} />
              </Button.Icon>
              <Button.Label>{t('history.clearAll')}</Button.Label>
            </Button>
          </div>

          {conversations.length === 0 ? (
            <div {...stylex.props(styles.emptyState)}>
              <History size={28} />
              <Typography variant="bodyMd" color="weak">
                {t('history.emptyTitle')}
              </Typography>
              <Typography variant="captionMd" color="weak">
                {t('history.emptyHint')}
              </Typography>
            </div>
          ) : (
            <div {...stylex.props(styles.list)}>
              {conversations.map((conversation) => (
                <ConversationHistoryItem
                  key={conversation.id}
                  conversation={conversation}
                  expanded={expandedId === conversation.id}
                  exporting={exportingId === conversation.id}
                  onToggleExpand={() =>
                    setExpandedId((prev) =>
                      prev === conversation.id ? null : conversation.id
                    )
                  }
                  onExportPdf={() => void handleExport(conversation.id)}
                  onDelete={() => {
                    if (expandedId === conversation.id) {
                      setExpandedId(null);
                    }
                    void onDelete(conversation.id);
                  }}
                />
              ))}
            </div>
          )}
        </Card.Content>
      </Card>
    </div>
  );
};
