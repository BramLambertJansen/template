// A package that does not exist: without install the guard sees exactly this.
import { x } from 'package-that-does-not-exist';

export const unknown = x;
