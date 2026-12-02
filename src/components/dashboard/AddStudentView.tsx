import React from 'react';
import { GlobalStudentDatabaseView } from './GlobalStudentDatabaseView';

interface AddStudentViewProps {
  onNavigateToClasses?: () => void;
}

export const AddStudentView: React.FC<AddStudentViewProps> = ({ onNavigateToClasses }) => {
  return (
    <GlobalStudentDatabaseView
      defaultShowEnroll={true}
      onNavigateToClasses={onNavigateToClasses}
    />
  );
};
