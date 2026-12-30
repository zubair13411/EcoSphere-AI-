import React from 'react';
import {
  Activity,
  AlertOctagon,
  BookOpen,
  CheckSquare,
  ClipboardCheck,
  Cpu,
  Droplets,
  FilePlus2,
  FileText,
  FlaskConical,
  Gauge,
  GitBranch,
  History,
  LayoutDashboard,
  Lightbulb,
  Map,
  Mountain,
  Radio,
  Recycle,
  Satellite,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trees,
  TrendingUp,
  Users,
  Wind,
  Workflow,
} from 'lucide-react';
import type { NavItemConfig } from '../../app/roles';

export function renderNavIcon(iconKey: NavItemConfig['iconKey'], className = 'h-4 w-4 shrink-0'): React.ReactNode {
  switch (iconKey) {
    case 'dashboard':
      return <LayoutDashboard className={className} />;
    case 'map':
      return <Map className={className} />;
    case 'water':
      return <Droplets className={className} />;
    case 'air':
      return <Wind className={className} />;
    case 'soil':
      return <Mountain className={className} />;
    case 'satellite':
      return <Satellite className={className} />;
    case 'hydrology':
      return <GitBranch className={className} />;
    case 'science':
      return <FlaskConical className={className} />;
    case 'sensors':
      return <Cpu className={className} />;
    case 'risk':
      return <ShieldAlert className={className} />;
    case 'anomalies':
      return <AlertOctagon className={className} />;
    case 'forecasts':
      return <TrendingUp className={className} />;
    case 'digitalTwin':
      return <Workflow className={className} />;
    case 'recommendations':
      return <Lightbulb className={className} />;
    case 'reports':
      return <FileText className={className} />;
    case 'verification':
      return <CheckSquare className={className} />;
    case 'queue':
      return <ClipboardCheck className={className} />;
    case 'waste':
      return <Recycle className={className} />;
    case 'trees':
      return <Trees className={className} />;
    case 'interventions':
      return <Activity className={className} />;
    case 'impact':
      return <Gauge className={className} />;
    case 'research':
      return <BookOpen className={className} />;
    case 'users':
      return <Users className={className} />;
    case 'stations':
      return <Radio className={className} />;
    case 'configuration':
      return <Settings className={className} />;
    case 'content':
      return <FilePlus2 className={className} />;
    case 'audit':
      return <History className={className} />;
    case 'ledger':
      return <ShieldCheck className={className} />;
    default:
      return <LayoutDashboard className={className} />;
  }
}
