/** The questionnaire commands (ADR 0058), grouped as the registry names them. */
import {
  questionnaireAnswers,
  questionnaireArchive,
  questionnaireList,
  questionnaireSave,
  questionnaireView,
} from './admin.ts';
import { questionnaireAnswer, questionnairePortalView } from './portal.ts';
import { questionnaireRemindDue, questionnaireSend } from './send.ts';

export const QUESTIONNAIRE_COMMANDS = {
  questionnaire: {
    list: questionnaireList,
    view: questionnaireView,
    save: questionnaireSave,
    archive: questionnaireArchive,
    answers: questionnaireAnswers,
    send: questionnaireSend,
    portalView: questionnairePortalView,
    answer: questionnaireAnswer,
    remindDue: questionnaireRemindDue,
  },
} as const;
