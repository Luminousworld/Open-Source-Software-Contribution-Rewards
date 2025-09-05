import { describe, it, expect, beforeEach } from 'vitest';

// Mock Clarinet contract interaction
const mockContract = {
  rewards: new Map(),
  projects: new Map(),
  contributors: new Map(),
  contributions: new Map(),
  rewardPool: 0,
  timestampCounter: 0,
  contributionCounter: 0
};

// Mock contract functions
const contractFunctions = {
  registerProject: (projectId, name, description) => {
    if (mockContract.projects.has(projectId)) {
      return { success: false, error: 'err-already-exists' };
    }
    
    mockContract.timestampCounter++;
    mockContract.projects.set(projectId, {
      owner: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
      name,
      description,
      totalRewards: 0,
      active: true,
      createdAt: mockContract.timestampCounter
    });
    
    return { success: true, value: projectId };
  },

  submitContribution: (projectId, type, linesAdded, linesRemoved, complexityScore) => {
    if (!mockContract.projects.has(projectId)) {
      return { success: false, error: 'err-not-found' };
    }

    const project = mockContract.projects.get(projectId);
    if (!project.active) {
      return { success: false, error: 'err-not-found' };
    }

    // Calculate reward
    const baseReward = 100;
    const lineMultiplier = linesAdded + Math.floor(linesRemoved / 2);
    const complexityBonus = complexityScore * 10;
    
    let typeMultiplier = 100;
    if (type === 'feature') typeMultiplier = 150;
    else if (type === 'bug-fix') typeMultiplier = 120;
    else if (type === 'documentation') typeMultiplier = 80;

    const rewardAmount = Math.floor(((baseReward + lineMultiplier + complexityBonus) * typeMultiplier) / 100);
    
    if (rewardAmount <= 0) {
      return { success: false, error: 'err-invalid-amount' };
    }

    mockContract.contributionCounter++;
    mockContract.timestampCounter++;
    
    const contributionId = mockContract.contributionCounter;
    const contributor = 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM';

    // Record contribution
    mockContract.contributions.set(contributionId, {
      contributor,
      projectId,
      contributionType: type,
      linesAdded,
      linesRemoved,
      complexityScore,
      verified: false,
      rewardAmount,
      timestamp: mockContract.timestampCounter
    });

    // Update or create contributor
    if (mockContract.contributors.has(contributor)) {
      const existing = mockContract.contributors.get(contributor);
      mockContract.contributors.set(contributor, {
        ...existing,
        totalContributions: existing.totalContributions + 1,
        reputationScore: existing.reputationScore + complexityScore
      });
    } else {
      mockContract.contributors.set(contributor, {
        totalContributions: 1,
        totalEarned: 0,
        reputationScore: complexityScore,
        joinedAt: mockContract.timestampCounter
      });
    }

    return { success: true, value: contributionId };
  },

  fundRewardPool: (amount) => {
    if (amount <= 0) {
      return { success: false, error: 'err-invalid-amount' };
    }
    mockContract.rewardPool += amount;
    return { success: true, value: amount };
  },

  verifyContribution: (contributionId) => {
    if (!mockContract.contributions.has(contributionId)) {
      return { success: false, error: 'err-not-found' };
    }

    const contribution = mockContract.contributions.get(contributionId);
    if (contribution.verified) {
      return { success: false, error: 'err-already-exists' };
    }

    if (mockContract.rewardPool < contribution.rewardAmount) {
      return { success: false, error: 'err-insufficient-balance' };
    }

    // Mark as verified
    contribution.verified = true;
    mockContract.contributions.set(contributionId, contribution);

    // Deduct from pool
    mockContract.rewardPool -= contribution.rewardAmount;

    // Update contributor earnings
    const contributor = mockContract.contributors.get(contribution.contributor);
    contributor.totalEarned += contribution.rewardAmount;
    mockContract.contributors.set(contribution.contributor, contributor);

    // Update project total rewards
    const project = mockContract.projects.get(contribution.projectId);
    project.totalRewards += contribution.rewardAmount;
    mockContract.projects.set(contribution.projectId, project);

    return { success: true, value: contribution.rewardAmount };
  },

  getRewardPool: () => mockContract.rewardPool,
  getProject: (projectId) => mockContract.projects.get(projectId),
  getContribution: (contributionId) => mockContract.contributions.get(contributionId),
  getContributor: (contributor) => mockContract.contributors.get(contributor)
};

describe('Contribution Rewards Smart Contract', () => {
  beforeEach(() => {
    // Reset contract state
    mockContract.projects.clear();
    mockContract.contributors.clear();
    mockContract.contributions.clear();
    mockContract.rewardPool = 0;
    mockContract.timestampCounter = 0;
    mockContract.contributionCounter = 0;
  });

  describe('Project Registration', () => {
    it('should register a new project successfully', () => {
      const result = contractFunctions.registerProject(
        'test-project',
        'Test Project',
        'A test project for contributions'
      );

      expect(result.success).toBe(true);
      expect(result.value).toBe('test-project');

      const project = contractFunctions.getProject('test-project');
      expect(project.name).toBe('Test Project');
      expect(project.active).toBe(true);
      expect(project.totalRewards).toBe(0);
    });

    it('should prevent duplicate project registration', () => {
      contractFunctions.registerProject('duplicate', 'First', 'First project');
      
      const result = contractFunctions.registerProject('duplicate', 'Second', 'Second project');
      
      expect(result.success).toBe(false);
      expect(result.error).toBe('err-already-exists');
    });
  });

  describe('Contribution Submission', () => {
    beforeEach(() => {
      contractFunctions.registerProject('active-project', 'Active Project', 'Test project');
    });

    it('should submit a feature contribution with correct reward calculation', () => {
      const result = contractFunctions.submitContribution(
        'active-project',
        'feature',
        50, // lines added
        10, // lines removed
        5   // complexity score
      );

      expect(result.success).toBe(true);
      expect(result.value).toBe(1); // First contribution ID

      const contribution = contractFunctions.getContribution(1);
      expect(contribution.contributionType).toBe('feature');
      expect(contribution.verified).toBe(false);
      // Expected reward: ((100 + 50 + 5) + (5 * 10)) * 1.5 = (205) * 1.5 = 307.5 -> 307
      expect(contribution.rewardAmount).toBe(307);
    });

    it('should create new contributor on first submission', () => {
      contractFunctions.submitContribution('active-project', 'bug-fix', 20, 5, 3);

      const contributor = contractFunctions.getContributor('ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM');
      expect(contributor.totalContributions).toBe(1);
      expect(contributor.totalEarned).toBe(0); // Not yet verified
      expect(contributor.reputationScore).toBe(3);
    });

    it('should fail for non-existent project', () => {
      const result = contractFunctions.submitContribution(
        'non-existent',
        'code',
        10, 0, 1
      );

      expect(result.success).toBe(false);
      expect(result.error).toBe('err-not-found');
    });
  });

  describe('Reward Pool Management', () => {
    it('should fund reward pool successfully', () => {
      const result = contractFunctions.fundRewardPool(1000);

      expect(result.success).toBe(true);
      expect(result.value).toBe(1000);
      expect(contractFunctions.getRewardPool()).toBe(1000);
    });

    it('should reject zero or negative funding', () => {
      const result = contractFunctions.fundRewardPool(0);

      expect(result.success).toBe(false);
      expect(result.error).toBe('err-invalid-amount');
    });
  });

  describe('Contribution Verification', () => {
    beforeEach(() => {
      contractFunctions.registerProject('test-project', 'Test', 'Test project');
      contractFunctions.fundRewardPool(1000);
      contractFunctions.submitContribution('test-project', 'code', 30, 5, 2);
    });

    it('should verify contribution and distribute rewards', () => {
      const result = contractFunctions.verifyContribution(1);

      expect(result.success).toBe(true);

      const contribution = contractFunctions.getContribution(1);
      expect(contribution.verified).toBe(true);

      const contributor = contractFunctions.getContributor('ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM');
      expect(contributor.totalEarned).toBeGreaterThan(0);

      expect(contractFunctions.getRewardPool()).toBeLessThan(1000);
    });

    it('should fail verification with insufficient pool balance', () => {
      // Create a high-value contribution
      contractFunctions.submitContribution('test-project', 'feature', 500, 0, 50);
      
      const result = contractFunctions.verifyContribution(2);

      expect(result.success).toBe(false);
      expect(result.error).toBe('err-insufficient-balance');
    });

    it('should prevent double verification', () => {
      contractFunctions.verifyContribution(1);
      const result = contractFunctions.verifyContribution(1);

      expect(result.success).toBe(false);
      expect(result.error).toBe('err-already-exists');
    });
  });

  describe('Reward Calculation', () => {
    beforeEach(() => {
      contractFunctions.registerProject('calc-test', 'Calc Test', 'Test calculations');
    });

    it('should calculate higher rewards for feature contributions', () => {
      contractFunctions.submitContribution('calc-test', 'feature', 100, 0, 10);
      const featureContrib = contractFunctions.getContribution(1);

      contractFunctions.submitContribution('calc-test', 'code', 100, 0, 10);
      const codeContrib = contractFunctions.getContribution(2);

      expect(featureContrib.rewardAmount).toBeGreaterThan(codeContrib.rewardAmount);
    });

    it('should factor in complexity score', () => {
      contractFunctions.submitContribution('calc-test', 'code', 50, 0, 1);
      const simpleContrib = contractFunctions.getContribution(1);

      contractFunctions.submitContribution('calc-test', 'code', 50, 0, 10);
      const complexContrib = contractFunctions.getContribution(2);

      expect(complexContrib.rewardAmount).toBeGreaterThan(simpleContrib.rewardAmount);
    });
  });
});