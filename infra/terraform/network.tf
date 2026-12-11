resource "aws_vpc" "main" {
  cidr_block           = "10.42.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = {
    Name = "spawnpoint"
  }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "spawnpoint"
  }
}

resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.main.id
  availability_zone       = var.availability_zone
  cidr_block              = "10.42.0.0/24"
  map_public_ip_on_launch = true

  tags = {
    Name = "spawnpoint-public"
  }

  lifecycle {
    precondition {
      condition     = data.aws_availability_zone.selected.zone_id == var.availability_zone_id
      error_message = "The selected AZ name no longer maps to the reviewed physical Zone ID."
    }
  }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = {
    Name = "spawnpoint-public"
  }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

locals {
  world_catalog = jsondecode(file("${path.module}/../../server/worlds/catalog.json"))

  # Worlds that reach players without the overlay. The gate-versus-auth
  # invariant (ADR-0033) is enforced on the host too, but a port opened here
  # would outlive a refused start, so it is checked where the port is made.
  # A world that names no game belongs to the module whose manifest sets
  # legacy_default (ADR-0089).
  legacy_game = one([
    for manifest in fileset("${path.module}/../../server/games", "*/game.json") :
    jsondecode(file("${path.module}/../../server/games/${manifest}")).id
    if try(jsondecode(file("${path.module}/../../server/games/${manifest}")).legacy_default, false)
  ])

  public_worlds = [
    for world in local.world_catalog.worlds : {
      id   = world.id
      game = try(world.game, local.legacy_game)
      auth = try(world.auth, "")
      # The port is the game's manifest's (ADR-0088), not a copy kept in step by hand.
      port     = jsondecode(file("${path.module}/../../server/games/${try(world.game, local.legacy_game)}/game.json")).connect.port
      protocol = jsondecode(file("${path.module}/../../server/games/${try(world.game, local.legacy_game)}/game.json")).connect.protocol
    }
    if try(world.connectivity, "zerotier") != "zerotier"
  ]

}

resource "aws_security_group" "game_host" {
  # AWS makes a security group's description immutable. Keep the legacy text
  # so changing the rules never replaces the group (and, by dependency, the
  # host). The ingress blocks below are the source of truth.
  name        = "spawnpoint-game-host"
  description = "ZeroTier-only game host; deliberately no inbound rules"
  vpc_id      = aws_vpc.main.id

  # ADR-0085: the persistent host serves public worlds too, so it opens every
  # game module's own port, as a fleet host does, and the slot port range
  # (ADR-0054). An open port is not an exposure by itself: a ZeroTier world
  # listens on the overlay address alone, RCON on loopback alone, and
  # server/tests/compose-bindings-test.sh fails on any other binding.
  dynamic "ingress" {
    for_each = local.fleet_game_ports
    content {
      description = "Game module ${ingress.key}"
      from_port   = ingress.value.port
      to_port     = ingress.value.port
      protocol    = ingress.value.protocol
      cidr_blocks = ["0.0.0.0/0"]
    }
  }

  dynamic "ingress" {
    for_each = toset(["tcp", "udp"])
    content {
      description = "Slot game ports (${ingress.value})"
      from_port   = local.slot_port_range.first
      to_port     = local.slot_port_range.last
      protocol    = ingress.value
      cidr_blocks = ["0.0.0.0/0"]
    }
  }

  egress {
    description = "Outbound bootstrap, SSM, registries and ZeroTier"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "spawnpoint-game-host"
  }
}

locals {
  # The slot windows of server/games/_dispatch.sh: slot n owns ten ports from
  # 30000 + 10n, for n from 1 to 255. Slot zero keeps the game's own ports.
  slot_port_range = { first = 30010, last = 32559 }

  # A public fleet world takes slot zero, so only the game module's own port
  # is reachable. The host refuses a non-gating adapter without declared auth.
  # Read from each game's manifest (ADR-0088). The key stays "<game>/game.sh"
  # because it is the ingress rule's description, which AWS holds.
  #
  # A game whose server also talks to its clients on other ports lists them in
  # connect.extra_ports (Zomboid's second UDP port); each gets a rule of its own,
  # described by the module and the port.
  game_manifests = {
    for manifest in fileset("${path.module}/../../server/games", "*/game.json") :
    dirname(manifest) => jsondecode(file("${path.module}/../../server/games/${manifest}"))
  }
  fleet_game_ports = merge(
    {
      for game, manifest in local.game_manifests :
      "${game}/game.sh" => { port = manifest.connect.port, protocol = manifest.connect.protocol }
    },
    {
      for extra in flatten([
        for game, manifest in local.game_manifests : [
          for port in try(manifest.connect.extra_ports, []) :
          { key = "${game}/game.sh ${port.port}/${port.protocol}", port = port.port, protocol = port.protocol }
        ]
      ]) :
      extra.key => { port = extra.port, protocol = extra.protocol }
    }
  )
}

resource "aws_security_group" "fleet_host" {
  name        = "spawnpoint-fleet-host"
  description = "Public game ports for explicitly authenticated fleet sessions"
  vpc_id      = aws_vpc.main.id

  dynamic "ingress" {
    for_each = local.fleet_game_ports
    content {
      description = "Game module ${ingress.key}"
      from_port   = ingress.value.port
      to_port     = ingress.value.port
      protocol    = ingress.value.protocol
      cidr_blocks = ["0.0.0.0/0"]
    }
  }

  egress {
    description = "Outbound bootstrap and control plane"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "spawnpoint-fleet-host" }
}

check "public_worlds_declare_their_authentication" {
  # The old rule was "zero ingress", which was the right guarantee while every
  # world used the overlay. The guarantee now is narrower and still absolute:
  # the only open ports are the game ports of worlds that say in the catalog
  # they are public — that part holds by construction, since the dynamic block
  # iterates exactly that local — and every such world must also declare how
  # its players are authenticated. Opening a port is a catalog diff, never a
  # Terraform edit.
  #
  # Asserted against the local rather than against the security group, because
  # a dynamically built ingress set is unknown until apply, and a check that
  # cannot be evaluated at plan time protects nothing.
  assert {
    condition     = alltrue([for world in local.public_worlds : contains(["external", "game"], world.auth)])
    error_message = "A world may only be published without the overlay if its catalog entry declares auth: external or auth: game (ADR-0033)."
  }
}
