import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import {
  Badge,
  Button,
  Card,
  IconButton,
  TextArea,
  Typography,
} from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import { BookOpen, Plus, X } from 'lucide-react';
import { useI18n } from '../i18n/useI18n';

const styles = stylex.create({
  headerRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.space3,
  },
  titleGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
  },
  formStack: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space3,
    marginTop: spacing.space3,
  },
  actionsRow: {
    display: 'flex',
    justifyContent: 'flex-end',
  },
  chipGrid: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: spacing.space2,
    marginTop: spacing.space4,
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  termChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.space15,
    paddingTop: spacing.space1,
    paddingBottom: spacing.space1,
    paddingLeft: spacing.space2,
    paddingRight: spacing.space1,
    borderRadius: shape.radiusFull,
    backgroundColor: colors.backgroundRaised,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
});

interface GlossaryEditorProps {
  terms: string[];
  onSaveTerms: (terms: string[]) => Promise<void>;
}

export const GlossaryEditor: React.FC<GlossaryEditorProps> = ({
  terms,
  onSaveTerms,
}) => {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');

  const handleAdd = async () => {
    const incoming = draft
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;

    const merged = Array.from(new Set([...terms, ...incoming]));
    await onSaveTerms(merged);
    setDraft('');
  };

  const handleRemove = async (target: string) => {
    await onSaveTerms(terms.filter((item) => item !== target));
  };

  return (
    <Card>
      <Card.Content>
        <div {...stylex.props(styles.headerRow)}>
          <div {...stylex.props(styles.titleGroup)}>
            <BookOpen size={18} />
            <Card.Heading>{t('glossary.title')}</Card.Heading>
          </div>
          <Badge tone="neutral">
            <Badge.Label>{t('glossary.count', { count: terms.length })}</Badge.Label>
          </Badge>
        </div>

        <Card.Description>{t('glossary.desc')}</Card.Description>

        <div {...stylex.props(styles.formStack)}>
          <TextArea>
            <TextArea.Label>{t('glossary.inputLabel')}</TextArea.Label>
            <TextArea.Field
              rows={3}
              placeholder="Floogic, LoomVoice, StyleX, Kubernetes, OKR, sprint review..."
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </TextArea>
          <div {...stylex.props(styles.actionsRow)}>
            <Button
              variant="primary"
              tone="neutral"
              disabled={!draft.trim()}
              onClick={() => void handleAdd()}
            >
              <Button.Icon>
                <Plus size={15} />
              </Button.Icon>
              <Button.Label>{t('glossary.addBtn')}</Button.Label>
            </Button>
          </div>
        </div>

        <div {...stylex.props(styles.chipGrid)}>
          {terms.length === 0 ? (
            <Typography variant="bodySm" color="weak">
              {t('glossary.empty')}
            </Typography>
          ) : (
            terms.map((term) => (
              <span key={term} {...stylex.props(styles.termChip)}>
                <Typography variant="captionMd" color="strong">
                  {term}
                </Typography>
                <IconButton
                  aria-label={t('glossary.removeAria', { term })}
                  size="small"
                  variant="tertiary"
                  onClick={() => void handleRemove(term)}
                >
                  <X size={12} />
                </IconButton>
              </span>
            ))
          )}
        </div>
      </Card.Content>
    </Card>
  );
};
