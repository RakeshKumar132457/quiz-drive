import { IconName } from '../../shared/ui/icons';
import { RoadSignId } from './road-signs';

export type QuestionType = 'true-false' | 'multiple-choice';
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface QuizQuestion {
  id: string;
  text: string;
  type: QuestionType;
  /** 2 options for true-false (['FALSE', 'TRUE']), 3 options for multiple-choice */
  options: [string, string] | [string, string, string];
  correctIndex: number;
  category: string;
  difficulty: Difficulty;
  explanation: string;
  signId?: RoadSignId;
  isCustom?: boolean;
}

export interface QuizPack {
  id: string;
  name: string;
  shortName: string;
  description: string;
  accentColor: string;
  icon: IconName;
  questions: QuizQuestion[];
  isCustomPack?: boolean;
}

export interface QuestionDraft {
  text: string;
  type: QuestionType;
  options: string[];
  correctIndex: number;
  category: string;
  difficulty: Difficulty;
  explanation: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}
