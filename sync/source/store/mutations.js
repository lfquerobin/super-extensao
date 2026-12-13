export const mutationsDefinition={
  SET_LOCKED(state,value){state.locked=value;},
  LOAD_ACCOUNTS(state,profiles){state.accounts=profiles;},
  LOADING_START(state,key){state.loading[key]=true;},
  LOADING_END(state,key){state.loading[key]=false;},
};
