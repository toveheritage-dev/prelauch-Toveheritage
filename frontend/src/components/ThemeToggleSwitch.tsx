// From Uiverse.io by Praashoo7 - https://uiverse.io/Praashoo7/angry-starfish-78
// MIT License, Copyright (c) Praashoo7 (Prashant)

import React from 'react';
import { useTheme } from '../context/useTheme';
import './ThemeToggleSwitch.css';

interface ThemeToggleSwitchProps {
  className?: string;
}

export const ThemeToggleSwitch: React.FC<ThemeToggleSwitchProps> = ({
  className = '',
}) => {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <label
      className={`th-uiverse-switch ${className}`.trim()}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
    >
      <input
        type="checkbox"
        checked={isDark}
        onChange={toggleTheme}
        aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      />
      <span className="th-uiverse-slider" aria-hidden="true" />
    </label>
  );
};

export default ThemeToggleSwitch;
