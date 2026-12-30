import { useMemo } from 'react';
import { useAuth } from './authContext';
import { useShowcaseDemo } from '../demo/ShowcaseDemoContext';
import type { Role } from './roles';

export interface WorkspaceAccess {
  /** True if the user is authenticated either via Firebase OR active Showcase Demo session */
  isWorkspaceEnabled: boolean;
  /** True if currently in Showcase Demo mode */
  isShowcaseDemo: boolean;
  /** True if authenticated with a real verified Firebase user */
  isRealCloudUser: boolean;
  /** Display name of the active user */
  displayName: string;
  /** Primary identifier (Firebase UID or Showcase researcher ID) */
  effectiveUid: string;
  /** Effective roles assigned to the current user */
  effectiveRoles: Role[];
  /** Primary email of the active user */
  email: string;
  /** Organization affiliation */
  organizationName: string;
  /** Whether mutations are allowed */
  canPerformWrites: boolean;
}

export function useWorkspaceAccess(): WorkspaceAccess {
  const auth = useAuth();
  const demo = useShowcaseDemo();

  return useMemo(() => {
    if (demo.isShowcaseDemo && demo.showcaseIdentity) {
      return {
        isWorkspaceEnabled: true,
        isShowcaseDemo: true,
        isRealCloudUser: false,
        displayName: demo.showcaseIdentity.displayName,
        effectiveUid: demo.showcaseIdentity.uid,
        effectiveRoles: ['member', 'researcher', 'reviewer', 'admin'] as Role[],
        email: demo.showcaseIdentity.email,
        organizationName: demo.showcaseIdentity.organizationName,
        canPerformWrites: true,
      };
    }

    const isRealCloudUser = Boolean(auth.isAuthenticated && auth.firebaseUid && auth.emailVerified && !auth.isDemoMode);

    return {
      isWorkspaceEnabled: auth.isAuthenticated,
      isShowcaseDemo: false,
      isRealCloudUser,
      displayName: auth.profile.displayName || 'Guest Contributor',
      effectiveUid: auth.firebaseUid || auth.personaKey,
      effectiveRoles: auth.roles,
      email: auth.profile.email || '',
      organizationName: auth.profile.affiliation || 'Independent Contributor',
      canPerformWrites: auth.isAuthenticated,
    };
  }, [
    auth.isAuthenticated,
    auth.firebaseUid,
    auth.emailVerified,
    auth.isDemoMode,
    auth.profile.displayName,
    auth.profile.email,
    auth.profile.affiliation,
    auth.personaKey,
    auth.roles,
    demo.isShowcaseDemo,
    demo.showcaseIdentity,
  ]);
}
