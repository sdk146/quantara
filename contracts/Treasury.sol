// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

// Local prototype. Amounts use native base units. No arbitrary calls or token approvals.
contract Treasury {
    address public immutable owner = msg.sender;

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
    mapping(address => Agent) public agents;
    mapping(uint256 => Request) public requests;
    uint256 public reserved;
    uint256 public count;
    event Decision(address indexed agent, uint256 amount, uint256 id, string result);
    modifier onlyOwner() {
        require(msg.sender == owner, "Owner only");
        _;
    }
    constructor() payable {}

    function configure(address key, address recipient, uint256 budget, uint256 automatic, uint256 daily, bool paused)
        external
        onlyOwner
    {
        Agent storage a = agents[key];
        require(key != address(0) && key != owner && recipient != address(0), "Invalid address");
        require(budget >= a.spent && automatic <= daily && daily > 0, "Invalid limits");
        reserved = reserved - (a.budget - a.spent) + (budget - a.spent);
        require(reserved <= address(this).balance, "Insufficient unallocated balance");
        a.recipient = recipient;
        a.budget = budget;
        a.automatic = automatic;
        a.daily = daily;
        a.paused = paused;
        a.version++;
    }

    function check(Agent storage a, uint256 amount) internal view {
        require(a.version > 0 && !a.paused, "Agent inactive");
        require(amount > 0 && a.spent + amount <= a.budget, "Budget exceeded");
        uint256 today = block.timestamp / 1 days;
        require((a.day == today ? a.used : 0) + amount <= a.daily, "Daily limit exceeded");
    }

    function pay(address recipient, uint256 amount) external {
        Agent storage a = agents[msg.sender];
        check(a, amount);
        require(a.recipient == recipient, "Recipient blocked");
        if (amount > a.automatic) {
            requests[++count] = Request(msg.sender, amount, a.version, true);
            emit Decision(msg.sender, amount, count, "Pending");
        } else {
            transferFunds(msg.sender, amount, 0);
        }
    }

    function decide(uint256 id, bool approve) external onlyOwner {
        Request storage r = requests[id];
        require(r.open, "Request closed");
        r.open = false;
        if (!approve) {
            emit Decision(r.agent, r.amount, id, "Rejected");
            return;
        }
        Agent storage a = agents[r.agent];
        require(a.version == r.version, "Policy changed");
        check(a, r.amount);
        transferFunds(r.agent, r.amount, id);
    }

    function transferFunds(address key, uint256 amount, uint256 id) internal {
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
