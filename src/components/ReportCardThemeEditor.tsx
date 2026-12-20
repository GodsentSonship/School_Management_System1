import React from 'react';
import type { School } from '../types/edugap';
import { DocumentTemplateStudio } from './DocumentTemplateStudio';

interface ReportCardThemeEditorProps {
  school: School;
  actorUid: string;
  actorEmail: string;
  initialTab?: 'report_card' | 'id_card' | 'financial';
  onSaved?: (msg: string) => void;
  onSchoolUpdated?: (updated: School) => void;
}

export const ReportCardThemeEditor: React.FC<ReportCardThemeEditorProps> = (props) => {
  return <DocumentTemplateStudio {...props} />;
};

