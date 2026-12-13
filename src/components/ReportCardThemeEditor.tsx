import React from 'react';
import type { School } from '../types/edugap';
import { DocumentTemplateStudio } from './DocumentTemplateStudio';

interface ReportCardThemeEditorProps {
  school: School;
  actorUid: string;
  actorEmail: string;
  onSaved?: (msg: string) => void;
}

export const ReportCardThemeEditor: React.FC<ReportCardThemeEditorProps> = (props) => {
  return <DocumentTemplateStudio {...props} />;
};

