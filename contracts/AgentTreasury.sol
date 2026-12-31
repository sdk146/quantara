// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Native QMS testnet vault. Each independent agent signer can pay one vendor.
/// All amounts are in native base units. There are no arbitrary calldata calls.
contract AgentTreasury {
    struct Agent {
        address recipient;
        uint256 budget;
        uint256 spent;
        uint256 automatic;
        uint256 daily;
        uint256 day;
        uint256 used;
        bool paused;
        uint256 version;
    }

    struct Request {
        address agent;
        uint256 amount;
        uint256 version;
        bool open;
    }

    // Storage keeps deployed runtime bytecode identical across wallets and blocks.
    address public owner;
    uint256 public deployedBlock;
    address[] public keys;
    mapping(address => Agent) public agents;
    mapping(address => string) public names;
    mapping(uint256 => Request) public requests;
    mapping(uint256 => address) private requestRecipients;
    // Sum of (budget - spent) over every configured signer, including paused signers.
    uint256 public reserved;
    uint256 public count;
    bool private entered;

    event Configured(
        address indexed agent,
        address indexed recipient,
        uint256 budget,
        uint256 automatic,
        uint256 daily,
        bool paused,
        uint256 version
    );
    // A zero id denotes immediate execution, a positive id links proposal and decision.
    event Decision(address indexed agent, uint256 amount, uint256 indexed id, string result);
    event Deposited(address indexed sender, uint256 amount);
    event Withdrawn(address indexed owner, uint256 amount);

    modifier onlyOwner() {
        require(msg.sender == owner, "Owner only");
        _;
    }

    modifier locked() {
        require(!entered, "Busy");
        entered = true;
        _;
        entered = false;
    }

    constructor() payable {
        owner = msg.sender;
        deployedBlock = block.number;
        if (msg.value != 0) emit Deposited(msg.sender, msg.value);
    }

    function agentCount() external view returns (uint256) {
        return keys.length;
    }

    function agentAt(uint256 index) external view returns (address key, string memory name, Agent memory policy) {
        key = keys[index];
        return (key, names[key], agents[key]);
    }

    /// Recipient is a snapshot, name is the current display label for the signer.
    function requestAt(uint256 id)
        external
        view
        returns (Request memory proposal, address recipient, string memory name, bool stale)
    {
        require(id > 0 && id <= count, "Unknown request");
        proposal = requests[id];
        recipient = requestRecipients[id];
        name = names[proposal.agent];
        stale = proposal.open && agents[proposal.agent].version != proposal.version;
    }

    function deposit() public payable locked {
        require(msg.value > 0, "Empty deposit");
        emit Deposited(msg.sender, msg.value);
    }

    receive() external payable {
        deposit();
    }

    function withdraw(uint256 amount) external onlyOwner locked {
        require(amount > 0 && amount <= address(this).balance - reserved, "Insufficient unallocated balance");
        emit Withdrawn(owner, amount);
        (bool ok,) = payable(owner).call{value: amount}("");
        require(ok, "Withdrawal failed");
    }

    /// A policy edit invalidates outstanding approvals. Spent and daily usage
    /// survive edits, so pausing, renaming or changing a vendor cannot reset caps.
    function configure(
        address key,
        address recipient,
        uint256 budget,
        uint256 automatic,
        uint256 daily,
        bool paused,
        string calldata name,
        uint256 expectedVersion
    ) external onlyOwner locked {
        require(key != address(0) && key != owner && key != address(this), "Invalid agent");
        require(recipient != address(0) && recipient != address(this), "Invalid recipient");
        require(bytes(name).length > 0 && bytes(name).length <= 48, "Invalid name");
        Agent storage a = agents[key];
        require(a.version == expectedVersion, "Policy changed");
        require(budget >= a.spent && automatic <= daily && daily > 0, "Invalid limits");

        uint256 others = reserved - (a.budget - a.spent);
        uint256 available = budget - a.spent;
        require(available <= address(this).balance - others, "Insufficient unallocated balance");
        reserved = others + available;
        if (a.version == 0) keys.push(key);
        names[key] = name;
        a.recipient = recipient;
        a.budget = budget;
        a.automatic = automatic;
        a.daily = daily;
        a.paused = paused;
        a.version++;
        emit Configured(key, recipient, budget, automatic, daily, paused, a.version);
    }

    function pay(address recipient, uint256 amount, uint256 expectedVersion) external locked {
        Agent storage a = agents[msg.sender];
        require(a.version == expectedVersion, "Policy changed");
        check(a, amount);
        require(a.recipient == recipient, "Recipient blocked");
        if (amount > a.automatic) {
            requests[++count] = Request(msg.sender, amount, a.version, true);
            requestRecipients[count] = recipient;
            emit Decision(msg.sender, amount, count, "Pending");
        } else {
            execute(msg.sender, amount, 0);
        }
    }

    function decide(uint256 id, bool approve) external onlyOwner locked {
        Request storage r = requests[id];
        require(r.open, "Request closed");
        r.open = false;
        if (!approve) {
            emit Decision(r.agent, r.amount, id, "Rejected");
            return;
        }
        Agent storage a = agents[r.agent];
        require(a.version == r.version, "Policy changed");
        // Pending proposals do not consume a budget. Recheck both hard caps at settlement.
        check(a, r.amount);
        execute(r.agent, r.amount, id);
    }

    function check(Agent storage a, uint256 amount) private view {
        require(a.version > 0 && !a.paused, "Agent inactive");
        require(amount > 0 && amount <= a.budget - a.spent, "Budget exceeded");
        uint256 used = a.day == block.timestamp / 1 days ? a.used : 0;
        require(used < a.daily && amount <= a.daily - used, "Daily limit exceeded");
    }

    function execute(address key, uint256 amount, uint256 id) private {
        Agent storage a = agents[key];
        uint256 today = block.timestamp / 1 days;
        if (a.day != today) {
            a.day = today;
            a.used = 0;
        }
        a.used += amount;
        a.spent += amount;
        reserved -= amount;
        emit Decision(key, amount, id, "Executed");
        (bool ok,) = payable(a.recipient).call{value: amount}("");
        require(ok, "Payment failed");
    }
}
