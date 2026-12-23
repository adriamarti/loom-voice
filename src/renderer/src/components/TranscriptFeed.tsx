import React, { useEffect, useRef } from 'react';
import * as stylex from '@stylexjs/stylex';
import { Badge, Button, Card, Typography } from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import { Languages, Trash2 } from 'lucide-react';
import type { TranscriptEntry } from '@shared/types';
import { useI18n } from '../i18n/useI18n';

const styles = stylex.create({
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.space3,
  },
  titleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
  },
  feed: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space2,
    minHeight: '210px',
    maxHeight: '300px',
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
  bubble: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space1,
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
  },
  inputBubble: {
    backgroundColor: colors.backgroundRaised,
    borderColor: colors.strokeWeak,
  },
  outputBubble: {
    backgroundColor: colors.fillBrandWeak,
    borderColor: colors.strokeBrandWeak,
  },
  bubbleMeta: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space2,
  },
});

interface TranscriptFeedProps {
  transcripts: TranscriptEntry[];
  sourceLanguage: string;
  targetLanguage: string;
  onClear: () => void;
}

export const TranscriptFeed: React.FC<TranscriptFeedProps> = ({
  transcripts,
  sourceLanguage,
  targetLanguage,
  onClear,
}) => {
  const { t, langLabel } = useI18n();
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcripts]);

  return (
    <Card>
      <Card.Content>
        <div {...stylex.props(styles.header)}>
          <div {...stylex.props(styles.titleRow)}>
            <Languages size={18} />
            <Card.Heading>{t('transcript.title')}</Card.Heading>
            <Badge tone="neutral">
              <Badge.Label>
                {langLabel(sourceLanguage)} → {langLabel(targetLanguage)}
              </Badge.Label>
            </Badge>
          </div>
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

        <div {...stylex.props(styles.feed)}>
          {transcripts.length === 0 ? (
            <div {...stylex.props(styles.emptyState)}>
              <Typography variant="bodyMd" color="weak">
                {t('transcript.emptyTitle')}
              </Typography>
              <Typography variant="captionMd" color="weak">
                {t('transcript.emptyHint')}
              </Typography>
            </div>
          ) : (
            transcripts.map((entry) => {
              const isInput = entry.direction === 'input';
              const time = new Date(entry.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
              return (
                <div
                  key={entry.id}
                  {...stylex.props(
                    styles.bubble,
                    isInput ? styles.inputBubble : styles.outputBubble
                  )}
                >
                  <div {...stylex.props(styles.bubbleMeta)}>
                    <Badge tone={isInput ? 'neutral' : 'brand'}>
                      <Badge.Label>
                        {isInput
                          ? t('transcript.you', { lang: langLabel(sourceLanguage) })
                          : t('transcript.sent', { lang: langLabel(targetLanguage) })}
                      </Badge.Label>
                    </Badge>
                    <Typography variant="captionSm" color="weak">
                      {time} {!entry.isFinal ? `· ${t('transcript.inProgress')}` : ''}
                    </Typography>
                  </div>
                  <Typography variant="bodyMd" color="strong">
                    {entry.text}
                  </Typography>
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
