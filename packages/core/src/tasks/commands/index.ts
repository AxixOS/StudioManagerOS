/** The commands of tasks and automations (ADR 0059), grouped as the registry names them. */
import {
  automationClaim,
  automationKeepTask,
  automationList,
  automationSave,
  automationSwitch,
} from '../../automations/commands/automations.ts';
import { taskAdd, taskDone, taskList, taskUpdate } from './tasks.ts';

export const TASK_COMMANDS = {
  task: { list: taskList, add: taskAdd, update: taskUpdate, done: taskDone },
  automation: {
    list: automationList,
    save: automationSave,
    switch: automationSwitch,
    claim: automationClaim,
    keepTask: automationKeepTask,
  },
} as const;
