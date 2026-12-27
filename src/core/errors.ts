/** A problem the user can fix. Its message is shown to them as is. */
export class ExamstackError extends Error {
  override name = 'ExamstackError';
}
