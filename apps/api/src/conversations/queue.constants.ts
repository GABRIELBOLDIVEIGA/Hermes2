export const MESSAGES_QUEUE = 'messages';
export const SEND_TURN_JOB = 'send-turn';

export interface SendTurnJobData {
  conversationId: string;
  /** cursor esperado no momento do agendamento; protege contra jobs duplicados. */
  expectedCursor: number;
  messageId: string;
}
