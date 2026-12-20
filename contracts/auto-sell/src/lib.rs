//! Automatic sells: a customer lets Rampear take a fixed amount of a token
//! (USDC) from their own Stellar account once per period, up to a number of
//! times, and Rampear pays the pesos to the customer's bank account each time.
//!
//! The customer signs one `create_plan`. It records the plan and, in the same
//! invocation, approves this contract on the token for the plan's total
//! (`amount` times `count`), so the tokens stay in the customer's account until
//! each collection. Rampear's worker calls `collect` when a period is due; the
//! contract moves `amount` from the customer to Rampear's treasury and moves
//! the next due time one period ahead. It never takes more than `amount` per
//! period, never before it is due and never more times than agreed, and the
//! customer can `cancel` at any time, which also revokes the approval.
//!
//! One plan per customer at a time: a token approval is one figure per
//! account and spender, so a second plan would share it with the first.
//! A Stellar approval lives until a ledger the customer picks, at most about
//! six months ahead on mainnet; `renew` approves the remaining total again.
//! That ledger is an argument, never read from the ledger here: the approval
//! is signed with the plan, and a value that moved between the simulation and
//! the transaction would no longer match the signature.
//!
//! There is no upgrade entry point: the rules cannot change under a plan.
#![no_std]

use soroban_sdk::{contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token, Address, Env};

const DAY: u64 = 86_400;
/// The shortest and longest period between two collections.
const MIN_PERIOD: u64 = DAY;
const MAX_PERIOD: u64 = 366 * DAY;
/// The most collections one plan allows (ten years of monthly sells).
const MAX_COUNT: u32 = 120;
/// How far ahead the first collection may be scheduled.
const MAX_START_DELAY: u64 = 366 * DAY;

/// Ledgers close about every five seconds: storage lives at least 60 days past its last use.
const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 60 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 120 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Token,
    Treasury,
    NextId,
    Plan(u64),
    /// The active plan of an owner, if any.
    OwnerPlan(Address),
}

/// A customer's automatic sell.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    pub owner: Address,
    /// Taken per collection, in the token's smallest unit.
    pub amount: i128,
    /// Seconds between two collections.
    pub period: u64,
    /// Ledger time (seconds) from which the next collection is allowed.
    pub next_at: u64,
    /// Collections left.
    pub remaining: u32,
    pub active: bool,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The amount is zero or negative.
    InvalidAmount = 1,
    /// The period is shorter than a day or longer than 366 days.
    InvalidPeriod = 2,
    /// No collections, or more than 120.
    InvalidCount = 3,
    /// The first collection is more than 366 days away.
    InvalidStart = 4,
    /// The owner already has an active plan.
    PlanExists = 5,
    /// No plan with that id.
    PlanNotFound = 6,
    /// The plan was cancelled or has no collections left.
    PlanInactive = 7,
    /// The period is not due yet.
    NotDue = 8,
    /// The plan's total does not fit the token's amounts.
    Overflow = 9,
}

#[contractevent(topics = ["plan_created"])]
pub struct PlanCreated {
    #[topic]
    pub plan_id: u64,
    #[topic]
    pub owner: Address,
    pub amount: i128,
    pub period: u64,
    pub count: u32,
}

#[contractevent(topics = ["collected"])]
pub struct Collected {
    #[topic]
    pub plan_id: u64,
    #[topic]
    pub owner: Address,
    pub amount: i128,
    pub remaining: u32,
}

#[contractevent(topics = ["plan_cancelled"])]
pub struct PlanCancelled {
    #[topic]
    pub plan_id: u64,
    #[topic]
    pub owner: Address,
    pub remaining: u32,
}

#[contract]
pub struct AutoSell;

#[contractimpl]
impl AutoSell {
    /// Fixes who collects (Rampear's worker), the token taken and where it goes.
    pub fn __constructor(env: Env, admin: Address, token: Address, treasury: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::Treasury, &treasury);
        env.storage().instance().set(&DataKey::NextId, &0u64);
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Admin).unwrap()
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Token).unwrap()
    }

    pub fn treasury(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Treasury).unwrap()
    }

    pub fn plan(env: Env, plan_id: u64) -> Plan {
        load(&env, plan_id)
    }

    /// The owner's active plan id, if any.
    pub fn plan_of(env: Env, owner: Address) -> Option<u64> {
        env.storage().persistent().get(&DataKey::OwnerPlan(owner))
    }

    /// Starts a plan: `amount` per `period` seconds, `count` times, the first
    /// one due at `first_at` (ledger time; now when it is in the past). The
    /// owner signs it, and with it the token approval for the whole plan,
    /// valid through ledger `approval_until`.
    pub fn create_plan(env: Env, owner: Address, amount: i128, period: u64, first_at: u64, count: u32, approval_until: u32) -> u64 {
        owner.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        if !(MIN_PERIOD..=MAX_PERIOD).contains(&period) {
            panic_with_error!(&env, Error::InvalidPeriod);
        }
        if count == 0 || count > MAX_COUNT {
            panic_with_error!(&env, Error::InvalidCount);
        }
        let now = env.ledger().timestamp();
        if first_at > now + MAX_START_DELAY {
            panic_with_error!(&env, Error::InvalidStart);
        }
        let owner_key = DataKey::OwnerPlan(owner.clone());
        if env.storage().persistent().has(&owner_key) {
            panic_with_error!(&env, Error::PlanExists);
        }
        let total = total_of(&env, amount, count);

        let plan_id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap();
        env.storage().instance().set(&DataKey::NextId, &(plan_id + 1));
        let plan = Plan { owner: owner.clone(), amount, period, next_at: first_at.max(now), remaining: count, active: true };
        save(&env, plan_id, &plan);
        env.storage().persistent().set(&owner_key, &plan_id);
        keep(&env, &owner_key);

        approve(&env, &owner, total, approval_until);
        PlanCreated { plan_id, owner, amount, period, count }.publish(&env);
        plan_id
    }

    /// Rampear takes one period's amount into the treasury once it is due.
    /// Missed periods are not made up: the next one is the first after now.
    pub fn collect(env: Env, plan_id: u64) -> i128 {
        Self::admin(env.clone()).require_auth();
        let mut plan = load(&env, plan_id);
        if !plan.active {
            panic_with_error!(&env, Error::PlanInactive);
        }
        let now = env.ledger().timestamp();
        if now < plan.next_at {
            panic_with_error!(&env, Error::NotDue);
        }

        let token = token::Client::new(&env, &Self::token(env.clone()));
        token.transfer_from(&env.current_contract_address(), &plan.owner, &Self::treasury(env.clone()), &plan.amount);

        plan.remaining -= 1;
        let mut next = plan.next_at + plan.period;
        if next <= now {
            next += ((now - next) / plan.period + 1) * plan.period;
        }
        plan.next_at = next;
        if plan.remaining == 0 {
            plan.active = false;
            env.storage().persistent().remove(&DataKey::OwnerPlan(plan.owner.clone()));
        } else {
            keep(&env, &DataKey::OwnerPlan(plan.owner.clone()));
        }
        save(&env, plan_id, &plan);
        Collected { plan_id, owner: plan.owner.clone(), amount: plan.amount, remaining: plan.remaining }.publish(&env);
        plan.amount
    }

    /// The owner ends the plan and revokes the approval.
    pub fn cancel(env: Env, plan_id: u64) {
        let mut plan = load(&env, plan_id);
        plan.owner.require_auth();
        if !plan.active {
            panic_with_error!(&env, Error::PlanInactive);
        }
        plan.active = false;
        save(&env, plan_id, &plan);
        env.storage().persistent().remove(&DataKey::OwnerPlan(plan.owner.clone()));
        approve(&env, &plan.owner, 0, 0);
        PlanCancelled { plan_id, owner: plan.owner, remaining: plan.remaining }.publish(&env);
    }

    /// The owner approves the remaining total again, through ledger `approval_until`.
    pub fn renew(env: Env, plan_id: u64, approval_until: u32) {
        let plan = load(&env, plan_id);
        plan.owner.require_auth();
        if !plan.active {
            panic_with_error!(&env, Error::PlanInactive);
        }
        approve(&env, &plan.owner, total_of(&env, plan.amount, plan.remaining), approval_until);
    }

    pub fn set_admin(env: Env, admin: Address) {
        Self::admin(env.clone()).require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
    }

    pub fn set_treasury(env: Env, treasury: Address) {
        Self::admin(env.clone()).require_auth();
        env.storage().instance().set(&DataKey::Treasury, &treasury);
    }
}

fn total_of(env: &Env, amount: i128, count: u32) -> i128 {
    amount.checked_mul(count as i128).unwrap_or_else(|| panic_with_error!(env, Error::Overflow))
}

/// Approves this contract on the token for `amount` from `owner` through ledger `live_until`
/// (the token refuses a past ledger, or one beyond Stellar's limit, for a positive amount).
fn approve(env: &Env, owner: &Address, amount: i128, live_until: u32) {
    let token = token::Client::new(env, &env.storage().instance().get::<_, Address>(&DataKey::Token).unwrap());
    token.approve(owner, &env.current_contract_address(), &amount, &live_until);
}

fn load(env: &Env, plan_id: u64) -> Plan {
    let key = DataKey::Plan(plan_id);
    let plan = env.storage().persistent().get(&key).unwrap_or_else(|| panic_with_error!(env, Error::PlanNotFound));
    keep(env, &key);
    plan
}

fn save(env: &Env, plan_id: u64, plan: &Plan) {
    let key = DataKey::Plan(plan_id);
    env.storage().persistent().set(&key, plan);
    keep(env, &key);
}

/// Keeps a persistent entry and the contract instance alive past their last use.
fn keep(env: &Env, key: &DataKey) {
    env.storage().persistent().extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

#[cfg(test)]
mod test;
