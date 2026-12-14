# Project P100 cloud control plane

Build from the repository root:

```powershell
docker build -f deploy/mining-p100/Dockerfile -t leeway-mining-p100:dev .
docker run --rm -p 18080:8080 leeway-mining-p100:dev
```

The image exposes `/health` and `/v1/p100/status`. `/v1/p100/start` deliberately returns HTTP 503 until qualified LeeWay software-compute workers and the complete LeeWay authority chain are implemented. The image contains no pool credentials, payout address, wallet, mining activation or physical-GPU claim.
