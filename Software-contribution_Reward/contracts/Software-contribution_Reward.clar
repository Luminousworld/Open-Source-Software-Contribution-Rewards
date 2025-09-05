;; Open Source Software Contribution Rewards Smart Contract
;; Version: 1.0

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-already-exists (err u102))
(define-constant err-insufficient-balance (err u103))
(define-constant err-invalid-amount (err u104))
(define-constant err-unauthorized (err u105))

;; Data Variables
(define-data-var reward-pool uint u0)
(define-data-var total-contributions uint u0)
(define-data-var reward-rate uint u100) ;; Base reward per contribution
(define-data-var timestamp-counter uint u0) ;; Manual timestamp counter

;; Data Maps
;; Project registry
(define-map projects 
  { project-id: (string-ascii 64) }
  { 
    owner: principal,
    name: (string-ascii 128),
    description: (string-ascii 256),
    total-rewards: uint,
    active: bool,
    created-at: uint
  }
)

;; Contributor data
(define-map contributors
  { contributor: principal }
  {
    total-contributions: uint,
    total-earned: uint,
    reputation-score: uint,
    joined-at: uint
  }
)

;; Individual contributions
(define-map contributions
  { contribution-id: uint }
  {
    contributor: principal,
    project-id: (string-ascii 64),
    contribution-type: (string-ascii 32), ;; "code", "documentation", "bug-fix", "feature"
    lines-added: uint,
    lines-removed: uint,
    complexity-score: uint,
    verified: bool,
    reward-amount: uint,
    timestamp: uint
  }
)

;; Project maintainers (who can verify contributions)
(define-map project-maintainers
  { project-id: (string-ascii 64), maintainer: principal }
  { authorized: bool }
)

;; Governance tokens for contributors
(define-map governance-tokens
  { holder: principal }
  { balance: uint }
)

;; Contribution counter
(define-data-var contribution-counter uint u0)

;; Private helper function to get next timestamp
(define-private (get-next-timestamp)
  (let
    ((current-ts (var-get timestamp-counter)))
    (var-set timestamp-counter (+ current-ts u1))
    (+ current-ts u1)
  )
)

;; Read-only functions

(define-read-only (get-project (project-id (string-ascii 64)))
  (map-get? projects { project-id: project-id })
)

(define-read-only (get-contributor (contributor principal))
  (map-get? contributors { contributor: contributor })
)

(define-read-only (get-contribution (contribution-id uint))
  (map-get? contributions { contribution-id: contribution-id })
)

(define-read-only (get-reward-pool)
  (var-get reward-pool)
)

(define-read-only (get-total-contributions)
  (var-get total-contributions)
)

(define-read-only (is-project-maintainer (project-id (string-ascii 64)) (maintainer principal))
  (default-to false (get authorized (map-get? project-maintainers { project-id: project-id, maintainer: maintainer })))
)

(define-read-only (get-governance-balance (holder principal))
  (default-to u0 (get balance (map-get? governance-tokens { holder: holder })))
)

;; Calculate reward based on contribution complexity and type
(define-read-only (calculate-reward (lines-added uint) (lines-removed uint) (complexity-score uint) (contribution-type (string-ascii 32)))
  (let
    (
      (base-reward (var-get reward-rate))
      (line-multiplier (+ lines-added (/ lines-removed u2))) ;; Deletions worth half of additions
      (complexity-bonus (* complexity-score u10))
      (type-multiplier (if (is-eq contribution-type "feature") u150
                       (if (is-eq contribution-type "bug-fix") u120
                       (if (is-eq contribution-type "documentation") u80 u100))))
    )
    (/ (* (+ base-reward line-multiplier complexity-bonus) type-multiplier) u100)
  )
)

;; Public functions

;; Register a new open source project
(define-public (register-project (project-id (string-ascii 64)) (name (string-ascii 128)) (description (string-ascii 256)))
  (let
    ((project-timestamp (get-next-timestamp)))
    (asserts! (is-none (map-get? projects { project-id: project-id })) err-already-exists)
    (map-set projects
      { project-id: project-id }
      {
        owner: tx-sender,
        name: name,
        description: description,
        total-rewards: u0,
        active: true,
        created-at: project-timestamp
      }
    )
    ;; Make project owner a maintainer by default
    (map-set project-maintainers
      { project-id: project-id, maintainer: tx-sender }
      { authorized: true }
    )
    (ok project-id)
  )
)

;; Add maintainer to project (only project owner)
(define-public (add-maintainer (project-id (string-ascii 64)) (maintainer principal))
  (let
    (
      (project (unwrap! (map-get? projects { project-id: project-id }) err-not-found))
    )
    (asserts! (is-eq (get owner project) tx-sender) err-owner-only)
    (map-set project-maintainers
      { project-id: project-id, maintainer: maintainer }
      { authorized: true }
    )
    (ok true)
  )
)

;; Submit a contribution (by contributor)
(define-public (submit-contribution 
  (project-id (string-ascii 64))
  (contribution-type (string-ascii 32))
  (lines-added uint)
  (lines-removed uint)
  (complexity-score uint)
)
  (let
    (
      (contribution-id (+ (var-get contribution-counter) u1))
      (reward-amount (calculate-reward lines-added lines-removed complexity-score contribution-type))
      (project (unwrap! (map-get? projects { project-id: project-id }) err-not-found))
      (contribution-timestamp (get-next-timestamp))
      (existing-contributor (map-get? contributors { contributor: tx-sender }))
    )
    (asserts! (get active project) err-not-found)
    (asserts! (> reward-amount u0) err-invalid-amount)
    
    ;; Record contribution
    (map-set contributions
      { contribution-id: contribution-id }
      {
        contributor: tx-sender,
        project-id: project-id,
        contribution-type: contribution-type,
        lines-added: lines-added,
        lines-removed: lines-removed,
        complexity-score: complexity-score,
        verified: false,
        reward-amount: reward-amount,
        timestamp: contribution-timestamp
      }
    )
    
    ;; Update or create contributor data
    (if (is-some existing-contributor)
      ;; Update existing contributor
      (let
        ((current-contributor (unwrap-panic existing-contributor)))
        (map-set contributors
          { contributor: tx-sender }
          (merge current-contributor {
            total-contributions: (+ (get total-contributions current-contributor) u1),
            reputation-score: (+ (get reputation-score current-contributor) complexity-score)
          })
        )
      )
      ;; Create new contributor
      (map-set contributors
        { contributor: tx-sender }
        {
          total-contributions: u1,
          total-earned: u0,
          reputation-score: complexity-score,
          joined-at: contribution-timestamp
        }
      )
    )
    
    ;; Update counter
    (var-set contribution-counter contribution-id)
    (ok contribution-id)
  )
)

;; Verify contribution and distribute reward (by project maintainer)
(define-public (verify-contribution (contribution-id uint))
  (let
    (
      (contribution (unwrap! (map-get? contributions { contribution-id: contribution-id }) err-not-found))
      (project-id (get project-id contribution))
      (contributor (get contributor contribution))
      (reward-amount (get reward-amount contribution))
    )
    (asserts! (is-project-maintainer project-id tx-sender) err-unauthorized)
    (asserts! (not (get verified contribution)) err-already-exists)
    (asserts! (>= (var-get reward-pool) reward-amount) err-insufficient-balance)
    
    ;; Mark as verified
    (map-set contributions
      { contribution-id: contribution-id }
      (merge contribution { verified: true })
    )
    
    ;; Transfer reward from pool
    (var-set reward-pool (- (var-get reward-pool) reward-amount))
    
    ;; Update contributor earnings
    (let
      (
        (contributor-data (unwrap! (map-get? contributors { contributor: contributor }) err-not-found))
      )
      (map-set contributors
        { contributor: contributor }
        (merge contributor-data {
          total-earned: (+ (get total-earned contributor-data) reward-amount)
        })
      )
    )
    
    ;; Update project total rewards
    (let
      (
        (project (unwrap! (map-get? projects { project-id: project-id }) err-not-found))
      )
      (map-set projects
        { project-id: project-id }
        (merge project {
          total-rewards: (+ (get total-rewards project) reward-amount)
        })
      )
    )
    
    ;; Issue governance tokens (1 token per 100 reward units)
    (let
      (
        (governance-amount (/ reward-amount u100))
        (current-governance (get-governance-balance contributor))
      )
      (if (> governance-amount u0)
        (map-set governance-tokens
          { holder: contributor }
          { balance: (+ current-governance governance-amount) }
        )
        true
      )
    )
    
    ;; Update totals
    (var-set total-contributions (+ (var-get total-contributions) u1))
    
    ;; Send reward to contributor (this would be actual token transfer in full implementation)
    (ok reward-amount)
  )
)

;; Fund the reward pool (by anyone)
(define-public (fund-reward-pool (amount uint))
  (begin
    (asserts! (> amount u0) err-invalid-amount)
    ;; In a full implementation, this would transfer STX or other tokens to the contract
    (var-set reward-pool (+ (var-get reward-pool) amount))
    (ok amount)
  )
)

;; Update reward rate (only contract owner)
(define-public (set-reward-rate (new-rate uint))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (var-set reward-rate new-rate)
    (ok new-rate)
  )
)

;; Deactivate project (only project owner)
(define-public (deactivate-project (project-id (string-ascii 64)))
  (let
    (
      (project (unwrap! (map-get? projects { project-id: project-id }) err-not-found))
    )
    (asserts! (is-eq (get owner project) tx-sender) err-owner-only)
    (map-set projects
      { project-id: project-id }
      (merge project { active: false })
    )
    (ok true)
  )
)

;; Governance: Vote on reward rate changes (placeholder for future governance)
(define-public (governance-vote (proposal-id uint) (support bool))
  (let
    (
      (voter-tokens (get-governance-balance tx-sender))
    )
    (asserts! (> voter-tokens u0) err-unauthorized)
    ;; Governance logic would be implemented here
    (ok true)
  )
)