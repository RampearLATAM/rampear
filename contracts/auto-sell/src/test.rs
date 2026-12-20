extern crate std;

use crate::{AutoSell, AutoSellClient, Error, Plan};
use soroban_sdk::testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation, Ledger as _};
use soroban_sdk::{symbol_short, token, Address, Env, IntoVal, Symbol};

const USDC: i128 = 10_000_000; // seven decimals, as on Stellar
const DAY: u64 = 86_400;
const MONTH: u64 = 30 * DAY;
const START: u64 = 1_800_000_000;
const LEDGER: u32 = 1_000_000;
/// The approval's last ledger, as the wallet picks it: about five months ahead.
const UNTIL: u32 = LEDGER + 2_600_000;

/// The contract panics with its errors, so a failed call surfaces them as contract errors.
fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

struct Setup<'a> {
    env: Env,
    admin: Address,
    treasury: Address,
    owner: Address,
    token: token::TokenClient<'a>,
    contract: AutoSellClient<'a>,
}

fn setup() -> Setup<'static> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    env.ledger().set_sequence_number(LEDGER);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let owner = Address::generate(&env);
    let issuer = Address::generate(&env);
    let asset = env.register_stellar_asset_contract_v2(issuer);
    token::StellarAssetClient::new(&env, &asset.address()).mint(&owner, &(1_000 * USDC));
    let id = env.register(AutoSell, (&admin, &asset.address(), &treasury));
    let token = token::TokenClient::new(&env, &asset.address());
    let contract = AutoSellClient::new(&env, &id);
    Setup { env, admin, treasury, owner, token, contract }
}

#[test]
fn creating_a_plan_approves_its_whole_total() {
    let s = setup();
    let id = s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &UNTIL);
    assert_eq!(id, 0);
    assert_eq!(s.contract.plan_of(&s.owner), Some(0));
    assert_eq!(s.contract.plan(&id), Plan { owner: s.owner.clone(), amount: 100 * USDC, period: MONTH, next_at: START, remaining: 12, active: true });
    assert_eq!(s.token.allowance(&s.owner, &s.contract.address), 1_200 * USDC);
    // Nothing moves until a collection.
    assert_eq!(s.token.balance(&s.owner), 1_000 * USDC);
}

#[test]
fn the_owner_signs_the_plan_and_its_approval() {
    let s = setup();
    s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &UNTIL);
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    let (who, invocation) = &auths[0];
    assert_eq!(who, &s.owner);
    assert_eq!(
        invocation.function,
        AuthorizedFunction::Contract((s.contract.address.clone(), Symbol::new(&s.env, "create_plan"), (&s.owner, 100 * USDC, MONTH, START, 12u32, UNTIL).into_val(&s.env)))
    );
    // The token approval is signed with the plan, with every argument fixed by the caller, so the
    // signature still matches when the transaction lands a few ledgers after its simulation.
    assert_eq!(invocation.sub_invocations.len(), 1);
    assert_eq!(
        invocation.sub_invocations[0].function,
        AuthorizedFunction::Contract((s.token.address.clone(), symbol_short!("approve"), (&s.owner, &s.contract.address, 1_200 * USDC, UNTIL).into_val(&s.env)))
    );
}

#[test]
fn an_approval_ending_in_the_past_is_refused() {
    let s = setup();
    assert!(s.contract.try_create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &(LEDGER - 1)).is_err());
    assert_eq!(s.contract.plan_of(&s.owner), None);
}

#[test]
fn rampear_collects_once_per_period_into_the_treasury() {
    let s = setup();
    let id = s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &UNTIL);

    assert_eq!(s.contract.collect(&id), 100 * USDC);
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, s.admin, "only Rampear's admin signs a collection");
    assert_eq!(auths[0].1, AuthorizedInvocation {
        function: AuthorizedFunction::Contract((s.contract.address.clone(), symbol_short!("collect"), (id,).into_val(&s.env))),
        sub_invocations: std::vec![],
    });

    assert_eq!(s.token.balance(&s.treasury), 100 * USDC);
    assert_eq!(s.token.balance(&s.owner), 900 * USDC);
    assert_eq!(s.token.allowance(&s.owner, &s.contract.address), 1_100 * USDC);
    let plan = s.contract.plan(&id);
    assert_eq!((plan.remaining, plan.next_at), (11, START + MONTH));

    // Not again within the same period.
    s.env.ledger().set_timestamp(START + MONTH - 1);
    assert_eq!(s.contract.try_collect(&id), Err(Ok(err(Error::NotDue))));
    s.env.ledger().set_timestamp(START + MONTH);
    s.contract.collect(&id);
    assert_eq!(s.token.balance(&s.treasury), 200 * USDC);
}

#[test]
fn missed_periods_are_not_made_up() {
    let s = setup();
    let id = s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &UNTIL);
    // Rampear's worker was down for three and a half months.
    s.env.ledger().set_timestamp(START + 3 * MONTH + MONTH / 2);
    s.contract.collect(&id);
    assert_eq!(s.contract.plan(&id).next_at, START + 4 * MONTH);
    assert_eq!(s.contract.try_collect(&id), Err(Ok(err(Error::NotDue))));
    assert_eq!(s.token.balance(&s.treasury), 100 * USDC);
}

#[test]
fn a_plan_ends_after_its_last_collection() {
    let s = setup();
    let id = s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &2, &UNTIL);
    s.contract.collect(&id);
    s.env.ledger().set_timestamp(START + MONTH);
    s.contract.collect(&id);
    s.env.ledger().set_timestamp(START + 2 * MONTH);
    assert_eq!(s.contract.try_collect(&id), Err(Ok(err(Error::PlanInactive))));
    assert_eq!(s.token.balance(&s.treasury), 200 * USDC);
    assert_eq!(s.token.allowance(&s.owner, &s.contract.address), 0);
    assert_eq!(s.contract.plan_of(&s.owner), None);
    // The owner can start a new one.
    assert_eq!(s.contract.create_plan(&s.owner, &(50 * USDC), &MONTH, &(START + 2 * MONTH), &3, &UNTIL), 1);
}

#[test]
fn cancelling_stops_collections_and_revokes_the_approval() {
    let s = setup();
    let id = s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &UNTIL);
    s.contract.cancel(&id);
    assert_eq!(s.env.auths()[0].0, s.owner);
    assert_eq!(s.token.allowance(&s.owner, &s.contract.address), 0);
    assert_eq!(s.contract.try_collect(&id), Err(Ok(err(Error::PlanInactive))));
    assert_eq!(s.contract.try_cancel(&id), Err(Ok(err(Error::PlanInactive))));
    assert_eq!(s.contract.plan_of(&s.owner), None);
    assert_eq!(s.token.balance(&s.owner), 1_000 * USDC);
}

#[test]
fn one_active_plan_per_owner() {
    let s = setup();
    s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &UNTIL);
    assert_eq!(s.contract.try_create_plan(&s.owner, &(10 * USDC), &DAY, &START, &5, &UNTIL), Err(Ok(err(Error::PlanExists))));
}

#[test]
fn a_collection_without_funds_fails_and_changes_nothing() {
    let s = setup();
    let id = s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &UNTIL);
    let elsewhere = Address::generate(&s.env);
    s.token.transfer(&s.owner, &elsewhere, &(950 * USDC));
    assert!(s.contract.try_collect(&id).is_err());
    let plan = s.contract.plan(&id);
    assert_eq!((plan.remaining, plan.next_at), (12, START));
    assert_eq!(s.token.balance(&s.treasury), 0);
}

#[test]
fn renewing_approves_what_is_left() {
    let s = setup();
    let id = s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &UNTIL);
    s.contract.collect(&id);
    s.contract.renew(&id, &UNTIL);
    assert_eq!(s.env.auths()[0].0, s.owner);
    assert_eq!(s.token.allowance(&s.owner, &s.contract.address), 1_100 * USDC);
}

#[test]
fn plans_outside_the_limits_are_refused() {
    let s = setup();
    let o = &s.owner;
    assert_eq!(s.contract.try_create_plan(o, &0, &MONTH, &START, &12, &UNTIL), Err(Ok(err(Error::InvalidAmount))));
    assert_eq!(s.contract.try_create_plan(o, &-1, &MONTH, &START, &12, &UNTIL), Err(Ok(err(Error::InvalidAmount))));
    assert_eq!(s.contract.try_create_plan(o, &USDC, &(DAY - 1), &START, &12, &UNTIL), Err(Ok(err(Error::InvalidPeriod))));
    assert_eq!(s.contract.try_create_plan(o, &USDC, &(367 * DAY), &START, &12, &UNTIL), Err(Ok(err(Error::InvalidPeriod))));
    assert_eq!(s.contract.try_create_plan(o, &USDC, &MONTH, &START, &0, &UNTIL), Err(Ok(err(Error::InvalidCount))));
    assert_eq!(s.contract.try_create_plan(o, &USDC, &MONTH, &START, &121, &UNTIL), Err(Ok(err(Error::InvalidCount))));
    assert_eq!(s.contract.try_create_plan(o, &USDC, &MONTH, &(START + 367 * DAY), &12, &UNTIL), Err(Ok(err(Error::InvalidStart))));
    assert_eq!(s.contract.try_create_plan(o, &i128::MAX, &MONTH, &START, &2, &UNTIL), Err(Ok(err(Error::Overflow))));
}

#[test]
fn a_start_in_the_past_means_now() {
    let s = setup();
    let id = s.contract.create_plan(&s.owner, &USDC, &MONTH, &(START - 10 * DAY), &3, &UNTIL);
    assert_eq!(s.contract.plan(&id).next_at, START);
}

#[test]
fn only_the_admin_changes_the_admin_and_the_treasury() {
    let s = setup();
    let new_admin = Address::generate(&s.env);
    let new_treasury = Address::generate(&s.env);
    s.contract.set_treasury(&new_treasury);
    assert_eq!(s.env.auths()[0].0, s.admin);
    s.contract.set_admin(&new_admin);
    assert_eq!(s.env.auths()[0].0, s.admin);
    assert_eq!(s.contract.admin(), new_admin);
    assert_eq!(s.contract.treasury(), new_treasury);
}

#[test]
fn nobody_but_the_admin_can_collect() {
    let s = setup();
    let id = s.contract.create_plan(&s.owner, &(100 * USDC), &MONTH, &START, &12, &UNTIL);
    // Only the owner's signature: not enough to take a period's amount.
    s.env.mock_auths(&[soroban_sdk::testutils::MockAuth {
        address: &s.owner,
        invoke: &soroban_sdk::testutils::MockAuthInvoke { contract: &s.contract.address, fn_name: "collect", args: (id,).into_val(&s.env), sub_invokes: &[] },
    }]);
    assert!(s.contract.try_collect(&id).is_err());
    s.env.set_auths(&[]);
    assert!(s.contract.try_collect(&id).is_err());
    assert_eq!(s.token.balance(&s.treasury), 0);
}
