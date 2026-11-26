'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Textarea } from '@studio/ui/form';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { LookAgain } from '@/features/onboarding/look-again.tsx';
import { errorText } from '@/features/shell/form-text.ts';
import { askAction } from './actions.ts';
import { ProposalCard, proposalName, type ProposalCardView } from './proposal-card.tsx';

type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; command: string }
  | {
      type: 'tool_result';
      toolUseId: string;
      command: string;
      outcome: 'done' | 'proposed' | 'refused' | 'failed';
      proposalId: string | null;
      code: string | null;
    }
  | { type: 'notice'; code: string };

export interface ConversationView {
  id: string;
  state: 'idle' | 'working' | 'failed' | 'paused';
  mine: boolean;
  person: string | null;
  /** Already written for the reader: the first of next month, on the studio's clock. */
  pausedUntil: string | null;
  messages: { id: string; kind: 'question' | 'answer' | 'results' | 'notice'; blocks: Block[] }[];
  proposals: ProposalCardView[];
}

/** One conversation with the assistant, and the place to ask in it (ADR 0056). */
export function Chat({
  slug,
  conversation,
  timeZone,
}: {
  slug: string;
  conversation: ConversationView | null;
  timeZone: string;
}) {
  const t = useTranslations();
  const working = conversation?.state === 'working';

  const proposals = new Map(conversation?.proposals.map((card) => [card.id, card]));
  return (
    <div className="grid gap-4">
      {conversation !== null && !conversation.mine && (
        <p role="status" className="rounded-lg border p-3 text-sm">
          {t('assistant.page.readOnly', { person: conversation.person ?? '' })}
        </p>
      )}
      <ol className="grid gap-3" aria-label={t('assistant.page.messages')}>
        {conversation?.messages.map((message) => (
          <li
            key={message.id}
            className={
              message.kind === 'question'
                ? 'max-w-[85%] justify-self-end whitespace-pre-wrap break-words rounded-lg bg-muted px-4 py-3'
                : 'grid max-w-full gap-2'
            }
          >
            {message.kind === 'question' && (
              <span className="sr-only">{t('assistant.page.asked')}</span>
            )}
            {message.blocks.map((block, index) => {
              const key = `${message.id}-${String(index)}`;
              switch (block.type) {
                case 'text':
                  return (
                    <p key={key} className="whitespace-pre-wrap break-words">
                      {block.text}
                    </p>
                  );
                case 'tool_use':
                  return null;
                case 'tool_result': {
                  const card =
                    block.proposalId === null ? undefined : proposals.get(block.proposalId);
                  if (card !== undefined) {
                    return (
                      <ProposalCard
                        key={key}
                        slug={slug}
                        proposal={card}
                        timeZone={timeZone}
                        mine={conversation.mine}
                      />
                    );
                  }
                  return (
                    <p key={key} className="text-xs text-muted-foreground">
                      {t(`assistant.tool.${block.outcome}`, {
                        what: proposalName(t, block.command),
                      })}
                    </p>
                  );
                }
                case 'notice':
                  return (
                    <p key={key} role="status" className="rounded-lg border p-3 text-sm">
                      {block.code === 'allowance_used'
                        ? t('assistant.notices.allowance_used', {
                            day: conversation.pausedUntil ?? '',
                          })
                        : t.has(`assistant.notices.${block.code}` as never)
                          ? t(`assistant.notices.${block.code}` as never)
                          : t('assistant.notices.failed')}
                    </p>
                  );
              }
            })}
          </li>
        ))}
      </ol>
      {working && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('assistant.state.working')}
        </p>
      )}
      {/* While the jobs app answers, the page asks for itself again: the model is never called from here. */}
      <LookAgain active={working} />
      {(conversation === null || conversation.mine) && (
        <Composer
          slug={slug}
          conversationId={conversation?.id ?? null}
          disabled={working || conversation?.state === 'paused'}
        />
      )}
    </div>
  );
}

function Composer({
  slug,
  conversationId,
  disabled,
}: {
  slug: string;
  conversationId: string | null;
  disabled: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [question, setQuestion] = useState('');
  const [errorCode, setErrorCode] = useState<string>();
  const [pending, startTransition] = useTransition();
  const error = errorCode === undefined ? undefined : errorText(t, errorCode);

  return (
    <form
      className="grid gap-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (question.trim() === '') return;
        startTransition(async () => {
          const result = await askAction(slug, conversationId, question);
          if (result.status !== 'done' || result.conversationId === undefined) {
            setErrorCode(result.code ?? 'unexpected');
            return;
          }
          setErrorCode(undefined);
          setQuestion('');
          if (conversationId === null) {
            router.push(`/studio/${slug}/assistant?c=${result.conversationId}`);
          } else {
            router.refresh();
          }
        });
      }}
    >
      <Field
        id="assistant-question"
        label={t('assistant.composer.label')}
        hint={t('assistant.composer.hint')}
        error={error}
      >
        <Textarea
          id="assistant-question"
          value={question}
          rows={3}
          maxLength={4000}
          onChange={(event) => {
            setQuestion(event.target.value);
          }}
          aria-invalid={error !== undefined}
          aria-describedby={fieldDescription(
            'assistant-question',
            t('assistant.composer.hint'),
            error,
          )}
        />
      </Field>
      <div>
        <Button type="submit" disabled={disabled || pending || question.trim() === ''}>
          {pending ? t('assistant.composer.asking') : t('assistant.composer.ask')}
        </Button>
      </div>
    </form>
  );
}
