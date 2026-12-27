import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { Badge, Button, Card, SegmentedControl, Typography } from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import {
  FileDown,
  Languages,
  Mic,
  PhoneIncoming,
  Subtitles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { groupTranscriptTurns } from '@shared/transcriptTurns';
import type { IncomingOutputMode, TranscriptEntry } from '@shared/types';
import { useI18n } from '../i18n/useI18n';

type SpeakerFilter = 'all' | 'self' | 'remote';

const styles = stylex.create({
  card: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
  },
  cardContent: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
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
  headerRight: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
    flexWrap: 'wrap',
  },
  feed: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space2,
    flex: 1,
    minHeight: '220px',
    overflowY: 'auto',
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  emptyState: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.space2,
    flex: 1,
    paddingTop: spacing.space8,
    paddingBottom: spacing.space8,
    textAlign: 'center',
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
    maxWidth: '84%',
    minWidth: '240px',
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

interface TranscriptFeedProps {
  transcripts: TranscriptEntry[];
  sourceLanguage: string;
  targetLanguage: string;
  incomingEnabled: boolean;
  incomingOutputMode: IncomingOutputMode;
  onClear: () => void;
  onExportPdf?: () => Promise<void>;
  exportingPdf?: boolean;
}

export const TranscriptFeed: React.FC<TranscriptFeedProps> = ({
  transcripts,
  sourceLanguage,
  targetLanguage,
  incomingEnabled,
  incomingOutputMode,
  onClear,
  onExportPdf,
  exportingPdf = false,
}) => {
  const { t, langLabel } = useI18n();
  const [filter, setFilter] = useState<SpeakerFilter>('all');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const turns = useMemo(() => groupTranscriptTurns(transcripts), [transcripts]);
  const visibleTurns = useMemo(
    () => (filter === 'all' ? turns : turns.filter((turn) => turn.speaker === filter)),
    [turns, filter]
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleTurns.length, transcripts]);

  return (
    <Card stylex={styles.card}>
      <Card.Content stylex={styles.cardContent}>
        <div {...stylex.props(styles.header)}>
          <div {...stylex.props(styles.titleRow)}>
            <Languages size={18} />
            <Card.Heading>{t('transcript.title')}</Card.Heading>
            <Badge tone="neutral">
              <Badge.Label>
                {langLabel(sourceLanguage)} {incomingEnabled ? '⇄' : '→'}{' '}
                {langLabel(targetLanguage)}
              </Badge.Label>
            </Badge>
            {incomingEnabled && (
              <Badge tone="information">
                <Badge.Icon>
                  {incomingOutputMode === 'audio' ? (
                    <Volume2 size={12} />
                  ) : (
                    <Subtitles size={12} />
                  )}
                </Badge.Icon>
                <Badge.Label>
                  {incomingOutputMode === 'audio'
                    ? t('audio.incomingModeAudio')
                    : t('audio.incomingModeText')}
                </Badge.Label>
              </Badge>
            )}
          </div>

          <div {...stylex.props(styles.headerRight)}>
            {incomingEnabled && (
              <SegmentedControl
                value={filter}
                onValueChange={(val) => setFilter(val as SpeakerFilter)}
              >
                <SegmentedControl.Item value="all">
                  <SegmentedControl.Label>{t('transcript.filterAll')}</SegmentedControl.Label>
                </SegmentedControl.Item>
                <SegmentedControl.Item value="self">
                  <SegmentedControl.Icon>
                    <Mic size={13} />
                  </SegmentedControl.Icon>
                  <SegmentedControl.Label>{t('transcript.filterSelf')}</SegmentedControl.Label>
                </SegmentedControl.Item>
                <SegmentedControl.Item value="remote">
                  <SegmentedControl.Icon>
                    <PhoneIncoming size={13} />
                  </SegmentedControl.Icon>
                  <SegmentedControl.Label>{t('transcript.filterRemote')}</SegmentedControl.Label>
                </SegmentedControl.Item>
              </SegmentedControl>
            )}

            {onExportPdf && (
              <Button
                variant="secondary"
                size="small"
                disabled={transcripts.length === 0 || exportingPdf}
                onClick={() => void onExportPdf()}
              >
                <Button.Icon>
                  <FileDown size={14} />
                </Button.Icon>
                <Button.Label>
                  {exportingPdf ? t('history.exportingPdf') : t('history.exportPdf')}
                </Button.Label>
              </Button>
            )}

            <Button
              variant="tertiary"
              size="small"
              disabled={transcripts.length === 0}
              onClick={onClear}
            >
              <Button.Icon>
                <Trash2 size={14} />
              </Button.Icon>
              <Button.Label>{t('transcript.clear')}</Button.Label>
            </Button>
          </div>
        </div>

        <div
          {...stylex.props(styles.feed)}
          role="log"
          aria-live="polite"
          aria-relevant="additions text"
        >
          {visibleTurns.length === 0 ? (
            <div {...stylex.props(styles.emptyState)}>
              <Typography variant="bodyMd" color="weak">
                {incomingEnabled
                  ? t('transcript.emptyBidirectional')
                  : t('transcript.emptyTitle')}
              </Typography>
              <Typography variant="captionMd" color="weak">
                {t('transcript.emptyHint')}
              </Typography>
            </div>
          ) : (
            visibleTurns.map((turn) => {
              const isSelf = turn.speaker === 'self';
              const time = new Date(turn.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });

              const origLang =
                turn.original?.language ?? (isSelf ? sourceLanguage : targetLanguage);
              const transLang =
                turn.translated?.language ?? (isSelf ? targetLanguage : sourceLanguage);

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
                        {!turn.translated
                          ? ` · ${t('transcript.translating')}`
                          : !turn.isFinal
                            ? ` · ${t('transcript.inProgress')}`
                            : ''}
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
            })
          )}
          <div ref={bottomRef} />
        </div>
      </Card.Content>
    </Card>
  );
};
